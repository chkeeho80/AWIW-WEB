import {sharedLiveFetch} from './shared-live-fetch.js';
import {getLocale} from '../shared/i18n.js';
import {activityProgressPercent} from '../shared/activity-progress.js';

const phases={
  queued:['Queued','대기 중'],submitting:['Submitting','작업 전달 중'],checking:['Checking status','상태 확인 중'],
  preparing:['Preparing','준비 중'],loading:['Loading model','모델 로딩 중'],starting:['Starting','시작 중'],stopping:['Stopping','종료 중'],
  generating:['Generating','생성 중'],sampling:['Sampling','생성 중'],decoding:['Decoding','복원 중'],saving:['Saving','저장 중'],
  encoding:['Encoding inputs','입력 준비 중'],'preparing-sampling':['Preparing generation','생성 준비 중'],polishing:['Refining','정제 중'],upscaling:['Upscaling','확대 중'],'starting-slow':['Still starting','시작 중'],
  downloading:['Downloading','다운로드 중'],scanning:['Scanning','스캔 중'],indexing:['Indexing','등록 중'],
  metadata:['Reading metadata','메타데이터 읽는 중'],thumbnails:['Preparing thumbnails','썸네일 준비 중'],
  syncing:['Syncing','동기화 중'],planning:['Planning the shoot','촬영 계획 중'],shooting:['Shooting the stand-in','회색 세트 촬영 중'],picture:['Drawing the first picture','첫 장면 그림 중'],realizing:['Making the video','실사화 중'],waiting:['Waiting','대기 중'],exporting:['Exporting','내보내는 중'],
  preparation:['Checking installation prerequisites','설치 조건 확인 중'],tools:['Preparing installation tools','설치 도구 준비 중'],
  source:['Preparing source files','소스 파일 준비 중'],python:['Preparing isolated Python','독립 Python 준비 중'],
  dependencies:['Installing runtime packages','실행 패키지 설치 중'],nodes:['Installing AWIW nodes','AWIW 노드 설치 중'],
  verify:['Checking installation','설치 확인 중'],register:['Registering the environment','실행 환경 등록 중'],
  start:['Starting the environment','실행 환경 시작 중'],accelerators:['Preparing acceleration','가속 기능 준비 중'],
};

// Mounted once in the shell. Read the shared task owner, never infer work from
// GPU usage or keep a separate frontend list of jobs submitted by this tab.
export function createGlobalTaskStatus({element,navigate,fetchImpl=globalThis.fetch,locale=getLocale,intervalMs=1500,idleMs=3000,timeoutMs=8000}){
  const doc=element.ownerDocument,win=doc.defaultView;
  let timer=null,timeout=null,controller=null,inFlight=false,disposed=false,failures=0,primaryId=null;
  let snapshot={items:[],total:0},stale=false,announcement='',observedAt=0,again=false;
  const listeners=new Set();
  let current=null;
  const publish=(primary,percent)=>{
    current={primary,total:snapshot.total,stale:stale||primary?.observationStatus==='disconnected',observedAt,percent};
    for(const listener of listeners)listener(current);
  };
  element.innerHTML='<span class="global-task-copy"><span class="global-task-heading"><span data-work-title></span><span data-work-count></span></span><span class="global-task-detail"><span data-work-phase></span><span data-work-value></span></span><span class="global-task-track" role="progressbar"><span data-work-fill></span></span></span>';
  const title=element.querySelector('[data-work-title]'),count=element.querySelector('[data-work-count]'),phase=element.querySelector('[data-work-phase]'),value=element.querySelector('[data-work-value]'),track=element.querySelector('[role="progressbar"]'),fill=element.querySelector('[data-work-fill]');
  // Fold: a running task opens the machine island by itself; the person can fold it back to the small island
  // (and open it again) so what lies beneath can be reached. The choice is kept (also across a reload) until they open it or every task is done.
  const FOLD_KEY='awiw.taskIslandFolded',island=element.parentElement;
  const fold=doc.createElement('button');fold.type='button';fold.className='global-task-fold';fold.hidden=true;
  fold.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  element.after(fold);
  let folded=false;try{folded=win.localStorage.getItem(FOLD_KEY)==='1';}catch{}
  function paintFold(){island?.classList.toggle('is-task-folded',folded);const label=folded?tr('Keep the task bar open','작업 바 펴 두기'):tr('Fold the task bar','작업 바 접기');setAttr(fold,'title',label);setAttr(fold,'aria-label',label);setAttr(fold,'aria-pressed',folded?'true':'false');}
  const toggleFold=event=>{event.stopPropagation();folded=!folded;try{win.localStorage.setItem(FOLD_KEY,folded?'1':'0');}catch{}paintFold();if(event.detail)fold.blur();};
  fold.addEventListener('click',toggleFold);
  // While the task bar is open the island grows only from its icon column (ring, ComfyUI), never from the bar
  // or the fold arrow; leaving the island lets it settle back to the bar.
  const ICON_COLUMN=56;
  const peek=event=>{if(!island)return;const r=island.getBoundingClientRect(),zoom=r.width/(island.offsetWidth||r.width)||1;if(event.clientX-r.left<ICON_COLUMN*zoom)island.classList.add('is-peek');};
  const unpeek=()=>island?.classList.remove('is-peek');
  const focusPeek=event=>{if(event.target!==fold&&event.target!==element)island.classList.add('is-peek');};
  const focusLeave=event=>{if(!island.contains(event.relatedTarget))unpeek();};
  island?.addEventListener('pointermove',peek);island?.addEventListener('pointerleave',unpeek);island?.addEventListener('focusin',focusPeek);island?.addEventListener('focusout',focusLeave);
  const live=doc.createElement('span');live.className='global-task-announcement';live.setAttribute('role','status');live.setAttribute('aria-live','polite');element.after(live);
  const tr=(en,ko)=>locale()==='ko'?ko:en;
  const setText=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
  const setAttr=(node,key,text)=>{if(text==null){if(node.hasAttribute(key))node.removeAttribute(key);}else if(node.getAttribute(key)!==String(text))node.setAttribute(key,String(text));};
  const visible=()=>doc.visibilityState!=='hidden';
  function announce(text){if(text!==announcement){announcement=text;setText(live,text);}}
  function render(){
    const items=snapshot.items;
    const previous=items.find(item=>item.id===primaryId),item=previous?.status==='running'?previous:items.find(item=>item.status==='running')||previous||items[0];
    // When every task is done the fold is let go, so the next task opens the island as before.
    if(!item){publish(null,null);element.hidden=true;fold.hidden=true;primaryId=null;if(folded){folded=false;try{win.localStorage.setItem(FOLD_KEY,'0');}catch{}paintFold();}if(announcement)announce(tr('All tasks finished','진행 중인 작업이 끝났어요'));return;}
    primaryId=item.id;element.hidden=false;fold.hidden=false;
    const delayed=stale||item.observationStatus==='disconnected';
    element.dataset.state=delayed?'stale':item.status;
    const label=item[locale()==='ko'?'titleKo':'titleEn']||item.titleEn||item.titleKo||tr('Background task','백그라운드 작업');
    const heading=item.target&&item.target!==label?label+' · '+item.target:label;
    const stage=delayed?tr('Status update delayed','상태 갱신 지연'):item.status==='queued'?tr('Queued','대기 중'):phases[item.phase]?tr(...phases[item.phase]):tr('Running','진행 중');
    const progress=item.progress;
    const percent=activityProgressPercent(item),known=percent!==null;
    const num=number=>Number(number).toLocaleString(locale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:1});
    const step=known&&progress.unit==='steps';
    const detail=known?(step?`${num(progress.completed)}/${num(progress.total)} `+tr('steps','스텝'):`${Math.floor(percent)}%`):'';
    const scope=progress?.scope==='node'?tr('Current node','현재 노드'):tr('Current stage','현재 단계');
    const progressHelp=known?`${scope}${progress.label?' · '+progress.label:''}: ${detail}`:tr('Progress is not available for this stage.','현재 단계는 진행률을 제공하지 않아요.');
    publish(item,percent);
    const more=Math.max(0,snapshot.total-1);
    setText(title,heading);setText(count,more?tr(`+${more}`,`외 ${more}개`):'');count.hidden=!more;
    setText(phase,stage);setText(value,detail);
    track.dataset.mode=known?'determinate':item.status==='queued'||delayed?'waiting':'indeterminate';
    setAttr(track,'aria-label',scope);setAttr(track,'aria-valuemin',known?'0':null);setAttr(track,'aria-valuemax',known?'100':null);setAttr(track,'aria-valuenow',known?String(Math.floor(percent)):null);setAttr(track,'aria-valuetext',known?progressHelp:stage);
    const width=known?percent+'%':'';if(fill.style.width!==width)fill.style.width=width;
    const help=[heading,stage,progressHelp,snapshot.total>1?tr(`${snapshot.total} active tasks`,`${snapshot.total}개 작업 진행 중`):'',tr('Open Tasks for details','클릭하면 Tasks에서 자세히 볼 수 있어요')].filter(Boolean).join('\n');
    setAttr(element,'title',help);setAttr(element,'aria-label',help.replaceAll('\n',' · '));
    // Announce stage changes, not each sampler step or download byte update.
    announce(`${heading} · ${stage}${more?tr(` · ${snapshot.total} tasks`,` · ${snapshot.total}개 작업`):''}`);
  }
  function schedule(){
    win.clearTimeout(timer);timer=null;
    if(disposed||!visible())return;
    timer=win.setTimeout(load,Math.min(30000,(snapshot.total?intervalMs:idleMs)*2**Math.min(failures,4)));
  }
  async function load(){
    if(disposed||inFlight||!visible())return;
    win.clearTimeout(timer);timer=null;inFlight=true;controller=new AbortController();
    const requestController=controller;
    try{
      const read=async()=>{const response=await sharedLiveFetch(fetchImpl,'/api/activity/work?limit=8',{signal:requestController.signal,cache:'no-store'});if(!response.ok)throw new Error('Work status unavailable');return response.json();};
      // The deadline also bounds adapters/browser requests that ignore abort.
      const data=await Promise.race([read(),new Promise((_,reject)=>{timeout=win.setTimeout(()=>{requestController.abort();reject(new Error('Work status timed out'));},timeoutMs);})]);if(disposed)return;
      if(!Array.isArray(data.items)||!Number.isSafeInteger(data.total)||data.total<0||data.items.some(item=>!item?.id||!['running','queued'].includes(item.status))||(data.total>0&&!data.items.length))throw new Error('Invalid work status');
      stale=data.availability?.status==='partial';
      if(!stale)observedAt=Date.now();
      if(!stale||data.items.length||!snapshot.total)snapshot=data;
      failures=stale?failures+1:0;render();
    }catch{if(!disposed){failures++;stale=true;render();}}
    finally{win.clearTimeout(timeout);timeout=null;inFlight=false;controller=null;if(again&&!disposed){again=false;wake();}else if(!disposed)schedule();}
  }
  const wake=()=>{win.clearTimeout(timer);timer=null;if(visible())void load();};
  const open=()=>{if(primaryId)navigate('tasks','all?id='+encodeURIComponent(primaryId));};
  element.addEventListener('click',open);doc.addEventListener('visibilitychange',wake);win.addEventListener('focus',wake);
  element.hidden=true;paintFold();void load();
  return{refresh:render,
    subscribe(listener){listeners.add(listener);if(current)listener(current);return()=>listeners.delete(listener);},
    reload(){if(inFlight)again=true;else wake();},
    dispose(){listeners.clear();disposed=true;win.clearTimeout(timer);win.clearTimeout(timeout);controller?.abort();element.removeEventListener('click',open);fold.removeEventListener('click',toggleFold);island?.removeEventListener('pointermove',peek);island?.removeEventListener('pointerleave',unpeek);island?.removeEventListener('focusin',focusPeek);island?.removeEventListener('focusout',focusLeave);island?.classList.remove('is-peek');fold.remove();island?.classList.remove('is-task-folded');doc.removeEventListener('visibilitychange',wake);win.removeEventListener('focus',wake);live.remove();}};
}
