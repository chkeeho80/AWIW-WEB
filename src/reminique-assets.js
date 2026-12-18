import { scenePairings } from './reminique-scene-pairs.js';

// Search state lives with this open dialog. Only vectors and the engine's
// preferences and the selected background batch survive closing it.
export function mountAssetKnowledge({body,state,signal,thumbnail,esc,L}) {
  const number = n=>n.toLocaleString();
  body.innerHTML = `<div class="rm-assets">
    <div class="rma-title"><div><h3>${L('자산 지식','Asset knowledge')}</h3>
      <p>${L('그림을 찾거나, 만들고 싶은 장면에 맞는 모델과 LoRA를 추천받아요.','Find pictures or get model and LoRA pairings for your scene.')}</p></div>
      <button type="button" role="switch" aria-checked="false" data-power hidden>${L('그림 검색','Image search')}<i></i></button>
    </div>
    <div class="rma-tools" hidden>
      <div class="rma-mode" role="group" aria-label="${L('검색 방식','Search mode')}">
        <button type="button" data-find-mode>${L('그림 찾기','Find pictures')}</button>
        <button type="button" data-scene-mode>${L('조합 추천','Pairings')}</button>
      </div>
      <form><input type="search" maxlength="240" autocomplete="off" aria-label="${L('그림 설명','Describe a picture')}"
        placeholder="${L('비가 그친 뒤 노을이 비치는 기차역','A train station at sunset after rain')}">
        <button>${L('찾기','Find')}</button></form>
      <button type="button" data-reference hidden></button>
      <button type="button" data-add-one hidden>${L('원본 분석','Analyze original')}</button>
    </div>
    <div class="rma-index" hidden>
      <span></span>
      <select aria-label="${L('분석할 최근 그림 수','Recent pictures to analyze')}"></select>
      <button type="button" data-index>${L('분석 시작','Analyze')}</button>
      <button type="button" data-stop hidden>${L('중지','Stop')}</button>
    </div>
    <div class="rma-build" hidden>
      <div>
        <strong>${L('기존 그림 · 백그라운드 분석','Library · Background analysis')}</strong>
        <select data-amount aria-label="${L('분석할 일반 그림 범위','Library image selection')}">
          ${[12,100,1000].map(n=>`<option value="${n}">${L('최근 등록 '+number(n)+'장',number(n)+' newest')}</option>`).join('')}
          <option value="all">${L('현재 일반 그림 전체','All current library pictures')}</option>
        </select>
        <button type="button" data-build="build">${L('한가할 때 분석','Start when idle')}</button>
        <button type="button" data-build="pause" hidden>${L('일시 정지','Pause')}</button>
        <button type="button" data-build="resume" hidden>${L('이어가기','Resume')}</button>
        <button type="button" data-build="cancel" hidden>${L('남은 분석 취소','Cancel remaining')}</button>
      </div>
      <progress hidden aria-label="${L('기존 그림 분석 진행률','Library analysis progress')}"></progress>
      <span role="status"></span>
      <small>${L('미분석 일반 그림만 이 PC에서 처리해요. 미리보기가 없으면 원본을 읽어요. 창을 닫아도 계속되고 앱을 다시 열면 이어져요.',
        'Only unindexed library images on this device. Uses previews when available, otherwise originals. Continues after closing this panel and resumes on app restart.')}</small>
    </div>
    <div class="rma-maintenance" hidden>
      <button type="button" data-renew role="switch" aria-checked="false"><i></i>${L('변경된 그림 자동 갱신','Refresh changed images')}</button>
      <span></span>
    </div>
    <div class="rma-message"><span role="status"></span><button type="button" data-latest hidden>${L('최근 그림','Latest')}</button>
      <button type="button" data-refresh hidden>${L('다시 확인','Check again')}</button></div>
    <div class="rma-grid"></div>
    <div class="rma-foot">${L('WeMM 3B · CPU로 분석해요. 검색어는 저장하지 않아요.','WeMM 3B · Runs on CPU. Searches are not saved.')}</div>
  </div>`;
  const root=body.firstElementChild;
  const $=selector=>root.querySelector(selector);
  const power=$('[data-power]'), grid=$('.rma-grid'), input=$('input'), stop=$('[data-stop]');
  const reference=$('[data-reference]'), size=$('select'), index=$('[data-index]');
  const renew=$('[data-renew]');
  const message=text=>{ $('.rma-message span').textContent=text; };
  const scene=scenePairings({root,signal,thumbnail,esc,L,run,message});
  const hint=L('장면에 어울리는 보유 모델과 LoRA를 찾아요. 예를 들어 ‘노을이 비치는 수채화 풍경’처럼 적어 보세요.',
    'Describe the scene, lighting or style, for example “a watercolor landscape at sunset”.');
  let info, busy=false, task;
  async function request(action,args={},abort=signal) {
    const response=await fetch('/api/reminique/asset-knowledge',{method:'POST',signal:abort,cache:'no-store',
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({action,...args})});
    if (!response.ok) throw Error(String(response.status));
    return response.json();
  }
  let poll;
  signal.addEventListener('abort',()=>clearTimeout(poll),{once:true});
  async function progress() {
    const snapshot=info,selection=info.build;
    try {
      const result=await request('progress');
      if (busy || signal.aborted || snapshot!==info || selection!==info.build) return;
      if (result.enabled===false) info=result;
      else {
        const same=result.build.job===info.build.job;
        if (!same || result.build.state!=='running') {
          const updated=await request('status');
          if (busy || signal.aborted || snapshot!==info || selection!==info.build) return;
          info=updated;
          if (info.enabled && !state.sceneMode && !state.similar && !state.text) {
            show(info.items);
            message(L('최근에 수정한 그림부터 보여드려요.','Recently modified pictures first.'));
          }
        } else {
          const added=result.build.added-info.build.added;
          info.indexed+=added;
          info.remaining=Math.max(0,info.remaining-added);
          info.build=result.build;
          info.refresh.recording=result.recording;
        }
      }
      if (!info.enabled) {
        grid.replaceChildren();
        message(L('그림 검색이 꺼져 있어요.','Image search is off.'));
      }
      controls();
    } catch {
      if (!busy && !signal.aborted && snapshot===info && selection===info.build) {
        $('.rma-build span').textContent=L('진행 상황을 다시 확인하고 있어요.','Rechecking progress…');
        poll=setTimeout(progress,8000);
      }
    }
  }
  function buildControls() {
    clearTimeout(poll);
    const b=info?.build;
    $('.rma-build').hidden=!info?.enabled || !b;
    if (!info?.enabled || !b) return;
    const running=b.state==='running', paused=b.state==='paused', active=running || paused;
    const recording=info.refresh.recording;
    $('[data-amount]').hidden=$('[data-build="build"]').hidden=active;
    $('[data-build="pause"]').hidden=!running;
    $('[data-build="resume"]').hidden=!paused;
    $('[data-build="cancel"]').hidden=!active;
    $('[data-build="build"]').disabled=$('[data-build="resume"]').disabled=busy || !recording || !info.ready;
    const meter=$('.rma-build progress');
    meter.hidden=!active;
    meter.max=b.total||1;
    meter.value=(b.added||0)+(b.skipped||0);
    const lines=[];
    if (running) lines.push(L('한가할 때 진행', 'Runs when idle'));
    if (paused) lines.push(L('일시 정지됨','Paused'));
    if (b.state==='complete') lines.push(b.total ? L('분석 종료','Finished') : L('대상 그림 없음','No eligible pictures'));
    if (b.state==='cancelled') lines.push(L('남은 분석 취소됨','Remainder cancelled'));
    if (b.total) {
      lines.push(number(meter.value)+' / '+number(b.total),L('추가 '+number(b.added)+'장',number(b.added)+' added'));
      if (b.previews) lines.push(L('미리보기 사용 '+number(b.previews)+'장',number(b.previews)+' from previews'));
      if (b.skipped) lines.push(L('건너뜀 '+number(b.skipped)+'장',number(b.skipped)+' skipped'));
    }
    if (!recording) lines.push(L('기억 기록이 꺼져 있어요','Memory recording is off'));
    if (!info.ready) lines.push(L('WeMM 확인 필요','Check WeMM'));
    $('.rma-build span').textContent=lines.join(' · ');
    if (running && !busy && !signal.aborted) poll=setTimeout(progress,4000);
  }
  function controls() {
    const on=!!info?.enabled, ready=on && info.ready;
    power.hidden=!info;
    power.setAttribute('aria-checked',String(on));
    $('.rma-tools').hidden=!on;
    $('.rma-index').hidden=!on;
    const update=info?.refresh;
    $('.rma-maintenance').hidden=!on || !update;
    if (on && update) {
      renew.setAttribute('aria-checked',String(update.enabled));
      const notes=[L('분석한 그림이 바뀌면 앱이 한가할 때만 다시 분석해요.','Only previously indexed images are reanalyzed when the app is idle.')];
      if (update.enabled && !update.recording) notes.push(L('기억 기록 중지로 대기 중','Paused while recording is off'));
      if (update.pending) notes.push(L('갱신 필요 '+number(update.pending)+'장',number(update.pending)+' to refresh'));
      if (update.unavailable) notes.push(L('연결 확인 필요 '+number(update.unavailable)+'장',number(update.unavailable)+' unavailable'));
      $('.rma-maintenance span').textContent=notes.join(' · ');
    }
    index.hidden=size.hidden=!ready || !info.remaining || !!task;
    stop.hidden=!task;
    reference.hidden=!!state.sceneMode || !state.reference || !info?.indexed;
    $('[data-add-one]').hidden=!ready || !state.reference;
    if (state.reference) reference.innerHTML=`<img src="${thumbnail(state.reference.id)}" alt="">${L('비슷한 그림','Similar')}`;
    for (const el of root.querySelectorAll('button,input,select')) el.disabled=busy && el!==stop;
    buildControls();
    const selecting=!!state.sceneMode;
    $('[data-find-mode]').setAttribute('aria-pressed',String(!selecting));
    $('[data-scene-mode]').setAttribute('aria-pressed',String(selecting));
    input.disabled=$('form button').disabled=busy || !on || (!selecting && (!info.indexed || !ready));
    $('form button').textContent=selecting ? L('추천받기','Suggest') : L('찾기','Find');
    input.setAttribute('aria-label',selecting ? L('만들고 싶은 장면','Describe your scene') : L('그림 설명','Describe a picture'));
    input.placeholder=selecting ? L('비 오는 밤, 네온사인이 빛나는 거리','A neon street on a rainy night') : L('비가 그친 뒤 노을이 비치는 기차역','A train station at sunset after rain');
    $('.rma-foot').textContent=selecting ? L('조합 추천은 허용한 기억만 참조해요. 새 작업을 열면 설명이 프롬프트로 들어가고 직접 생성을 눌러야 해요.',
      'Uses allowed memories only. Opening a draft copies your description to the prompt. You control generation.') :
      L('WeMM 3B · CPU로 분석해요. 검색어는 저장하지 않아요.','WeMM 3B · Runs on CPU. Searches are not saved.');
    $('[data-latest]').hidden=!on || !(state.text || state.similar || state.scene);
    root.classList.toggle('rma-busy',busy);
    if (!on) return;
    $('.rma-index span').textContent=L('검색할 수 있는 그림 '+number(info.indexed)+'장',number(info.indexed)+' pictures searchable');
    const selected=size.value;
    size.innerHTML=[4,12,24,100].filter((n,i,a)=>!i || a[i-1]<info.remaining).map(n=>{
      const count=number(Math.min(n,info.remaining));
      return `<option value="${n}">${L('최근 '+count+'장',count+' latest')}</option>`;
    }).join('');
    if ([...size.options].some(o=>o.value===selected)) size.value=selected;
  }
  async function run(work) {
    if (busy) return;
    busy=true;
    $('[data-refresh]').hidden=true;
    controls();
    try { await work(); }
    catch (error) {
      if (!signal.aborted) {
        grid.replaceChildren();
        message(error.message==='409' ? L('진행 중인 분석이 끝나면 다시 확인해 주세요.','Check again when analysis finishes.')
          : L('검색을 완료하지 못했어요. 그림과 실행 환경을 확인해 주세요.','Check the pictures and local search runtime.'));
        $('[data-refresh]').hidden=false;
      }
    } finally {
      busy=false;
      task=null;
      if (!signal.aborted) controls();
    }
  }
  function show(items) {
    state.sceneMode=false;
    state.scene='';
    grid.innerHTML=items.map(({id,name})=>`<div>
      <button type="button" data-picture="${esc(id)}" title="${esc(name)}"><img loading="lazy" src="${thumbnail(id)}" alt="">
        <span>${esc(name)}</span></button>
      <button type="button" data-pair-picture="${esc(id)}" aria-label="${esc(name)} · ${L('조합 추천','Pairings')}">${L('조합 추천','Pairings')} ↗</button>
      <button type="button" data-like="${esc(id)}" aria-label="${esc(name)} · ${L('비슷한 그림','Similar pictures')}">${L('비슷한 그림','Similar')}</button>
    </div>`).join('');
  }
  async function find(text,similar) {
    input.value=text || '';
    message(L('닮은 그림을 찾고 있어요…','Looking for matches…'));
    grid.replaceChildren();
    const {items,reference:source}=await request('search',similar ? {asset:similar} : {text});
    state.text=text;
    state.similar=similar;
    message(!items.length ? L('비교할 다른 그림을 먼저 분석해 주세요.','Analyze more pictures to compare.')
      : source ? L(source.name+'와 비슷한 그림','Similar to '+source.name) : L('설명과 가까운 순서로 보여드려요.','Closest matches first.'));
    show(items);
  }
  async function refresh(keep=false,note='') {
    grid.replaceChildren();
    message(L('검색 준비 상태를 확인하고 있어요…','Checking local search…'));
    info=await request('status');
    if (note && info.enabled && state.sceneMode) {
      state.scene='';
      message(note);
      return;
    }
    if (keep && info.enabled && state.sceneMode) {
      input.value=state.scene||'';
      if (state.scene) await scene(state.scene);
      else message(hint);
      return;
    }
    if (keep && info.enabled && info.indexed && (state.similar || (state.text && info.ready))) {
      await find(state.text,state.similar);
      return;
    }
    input.value=state.text=state.similar=state.scene='';
    if (!info.enabled) {
      message(L('그림 검색이 꺼져 있어요. 분석 기록은 그대로 보관돼요.','Search is off. Your index is preserved.'));
      return;
    }
    if (keep && state.sceneMode===undefined && (!info.indexed || !info.ready)) {
      state.sceneMode=true;
      message(hint);
      return;
    }
    show(info.items);
    if (!info.ready) {
      message(L('이 기기에서 WeMM 실행 파일과 모델을 확인할 수 없어요.','Local WeMM components are missing or could not be verified.'));
      $('[data-refresh]').hidden=false;
    } else if (!info.indexed && !note) {
      message(info.remaining ? L('바로 분석하거나 한가할 때 분석하도록 예약해 보세요.','Analyze now or choose background analysis.')
        : L('분석할 그림이 없어요. 갤러리에 그림을 추가해 주세요.','Add pictures to the Gallery to begin.'));
    } else message(note || L('최근에 수정한 그림부터 보여드려요.','Recently modified pictures first.'));
  }
  async function analyze(asset) {
    let added=0,skipped=0;
    const count=asset ? 1 : Math.min(Number(size.value),info.remaining);
    task=new AbortController();
    const abort=AbortSignal.any([task.signal,signal]);
    controls();
    try {
      while (added+skipped<count && !abort.aborted) {
        message(L('그림 분석 중','Analyzing pictures')+' · '+(added+skipped)+' / '+count);
        const result=await request('index',asset ? {asset} : {},abort);
        added+=result.added;
        skipped+=result.skipped;
        if (!result.added && !result.skipped) break;
      }
    } catch (error) {
      if (!abort.aborted) throw error;
    }
    if (signal.aborted) return;
    const stopped=abort.aborted;
    task=null;
    const note=(stopped ? L('중지했어요. ','Stopped. ') : '')+(asset && !added && !skipped && !stopped
      ? L('이미 분석한 그림이에요.','Already analyzed.') : L(added+'장 추가',added+' added'))
      +(skipped ? L(' · '+skipped+'장 건너뜀',' · '+skipped+' skipped') : '');
    await refresh(false,note);
  }
  $('form').addEventListener('submit',event=>{
    event.preventDefault();
    const text=input.value.trim();
    if (!text) { input.focus(); return; }
    if (state.sceneMode) {
      state.scene=text;
      void run(()=>scene(text));
    } else void run(()=>find(text,''));
  });
  input.addEventListener('input',()=>{
    if (!state.sceneMode || !state.scene || input.value.trim()===state.scene) return;
    state.scene='';
    grid.replaceChildren();
    message(hint);
    controls();
  });
  root.addEventListener('click',event=>{
    const el=event.target.closest('button');
    if (!el) return;
    if (el.matches('[data-scene-mode],[data-find-mode]')) {
      const selecting=el.hasAttribute('data-scene-mode');
      if (selecting===!!state.sceneMode) return;
      state.sceneMode=selecting;
      state.text=state.similar=state.scene='';
      grid.replaceChildren();
      if (selecting) message(hint);
      else {
        show(info.items);
        message(!info.ready ? L('이 기기의 WeMM 실행 환경을 확인해 주세요.','Check your local WeMM runtime.') :
          info.indexed ? L('최근에 분석한 그림이에요.','Recently indexed pictures.') : L('먼저 최근 그림을 분석해 주세요.','Analyze recent pictures first.'));
      }
      controls();
      input.focus();
    }
    else if (el===power) void run(async()=>{
      await request('configure',{enabled:!info.enabled});
      await refresh();
    });
    else if (el.dataset.build) void run(async()=>{
      const action=el.dataset.build, value=$('[data-amount]').value;
      const args=action==='build' ? {amount:value==='all'?value:Number(value)} : {job:info.build.job};
      info.build=await request(action,args);
      if (action!=='build') info=await request('status');
    });
    else if (el===renew) void run(async()=>{
      const result=await request('refresh',{enabled:!info.refresh.enabled});
      info.refresh.enabled=result.enabled;
    });
    else if (el===stop) task?.abort();
    else if (el===index) void run(()=>analyze());
    else if (el===reference) void run(()=>find('',state.reference.id));
    else if (el.hasAttribute('data-add-one')) void run(()=>analyze(state.reference.id));
    else if (el.dataset.like) void run(()=>find('',el.dataset.like));
    else if (el.matches('[data-latest],[data-refresh]')) void run(()=>refresh());
  });
  void run(()=>refresh(true));
}
