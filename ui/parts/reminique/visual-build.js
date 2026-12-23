// One selection is a snapshot unless the user explicitly chooses future images.
export function libraryAnalysis(L,number) {
  return `<div class="rma-build" hidden>
      <div>
        <strong>${L('그림 · 백그라운드 분석','Library · Background analysis')}</strong>
        <select data-amount aria-label="${L('분석할 일반 그림 범위','Library image selection')}">
          ${[12,100,1000].map(n=>`<option value="${n}">${L('최근 등록 '+number(n)+'장',number(n)+' newest')}</option>`).join('')}
          <option value="all">${L('현재 일반 그림 전체','All current library pictures')}</option>
          <option value="continuous">${L('기존·새 그림 계속 분석','Current and future images')}</option>
        </select>
        <button type="button" data-build="build">${L('한가할 때 분석','Start when idle')}</button>
        <button type="button" data-build="pause" hidden>${L('일시 정지','Pause')}</button>
        <button type="button" data-build="resume" hidden>${L('이어가기','Resume')}</button>
        <button type="button" data-build="cancel" hidden>${L('남은 분석 취소','Cancel remaining')}</button>
      </div>
      <progress hidden aria-label="${L('그림 분석 진행률','Library analysis progress')}"></progress>
      <span role="status"></span>
      <small>${L('미분석 일반 그림만 이 PC에서 처리해요. 미리보기가 없으면 원본을 읽어요. 창을 닫아도 계속되고 앱을 다시 열면 이어져요.',
        'Only unindexed library images on this device. Uses previews when available, otherwise originals. Continues after closing this panel and resumes on app restart.')}</small>
    </div>`;
}

export function analysisRequest(action,value,job) {
  if (action!=='build') return {job};
  return {amount:value==='all'||value==='continuous'?value:Number(value)};
}

export function showAnalysis({$,L,number,info,busy}) {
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
  meter.max=b.total||1;
  meter.value=(b.added||0)+(b.skipped||0);
  const lines=[];
  const continuous=active && b.continuous;
  const waiting=continuous && meter.value===b.total;
  meter.hidden=!active || waiting;
  $('[data-build="cancel"]').textContent=continuous ? L('계속 분석 끄기','Stop continuous analysis') : L('남은 분석 취소','Cancel remaining');
  if (continuous) lines.push(L('기존·새 그림 계속 분석','Current and future images'));
  if (running && recording && info.ready) lines.push(waiting ? L('새 그림 기다리는 중','Waiting for new images') : L('한가할 때 진행','Runs when idle'));
  if (paused) lines.push(L('일시 정지됨','Paused'));
  if (b.state==='complete') lines.push(b.total ? L('분석 종료','Finished') : L('대상 그림 없음','No eligible pictures'));
  if (b.state==='cancelled') lines.push(b.continuous ? L('계속 분석 꺼짐','Continuous analysis off') : L('남은 분석 취소됨','Remainder cancelled'));
  if (b.total) {
    lines.push(number(meter.value)+' / '+number(b.total),L('추가 '+number(b.added)+'장',number(b.added)+' added'));
    if (b.previews) lines.push(L('미리보기 사용 '+number(b.previews)+'장',number(b.previews)+' from previews'));
    if (b.skipped) lines.push(L('건너뜀 '+number(b.skipped)+'장',number(b.skipped)+' skipped'));
  }
  if (!recording) lines.push(L('기억 기록이 꺼져 있어요','Memory recording is off'));
  if (!info.ready) lines.push(L('WeMM 확인 필요','Check WeMM'));
  $('.rma-build span').textContent=lines.join(' · ');
  return running;
}
