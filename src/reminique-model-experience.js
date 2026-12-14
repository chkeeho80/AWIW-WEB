// Only the local history panel reads these summaries. No per-work links,
// prompts, paths or private experience counts go into provider requests.
export function renderModelExperience(data,L,esc) {
  const topics = {
    imageShape:L('화면 비율','Framing'),photoTemperature:L('색온도','Temperature'),
    photoContrast:L('명암 대비','Contrast'),photoSaturation:L('채도','Saturation'),
  };
  const trends = {
    learning:L('관찰 중','Observing'),consistent:L('꾸준히 일치','Consistent'),
    mixed:L('때마다 달라요','Mixed'),check:L('확인 필요','Check closely'),
  };
  const labels = {
    match:L('일치','Matched'),different:L('다름','Different'),
    missing:L('빠짐','Omitted'),uncertain:L('판단 보류','Unclear'),
  };
  function measure(item) {
    const keys = Object.keys(labels).filter(key=>item[key]>0);
    const bar = keys.map(key=>`<span class="${key}" style="flex:${item[key]}"></span>`).join('');
    const counts = keys.map(key=>labels[key]+' '+item[key]).join(' · ');
    return `<div class="rms-measure">
      <div>${topics[item.topic]}<span class="${item.trend}">${trends[item.trend]}</span></div>
      <div class="rms-scale" aria-hidden="true">${bar}</div>
      <small>${counts}</small>
    </div>`;
  }
  function stage(id,title) {
    const rows = data.items.filter(row=>row.stage===id);
    if (!rows.length) return '';
    return `<h3>${title}</h3>`+[...new Set(rows.map(item=>item.actor))].map(actor=>{
      const items = rows.filter(item=>item.actor===actor);
      items.sort((a,b)=>Object.keys(topics).indexOf(a.topic)-Object.keys(topics).indexOf(b.topic));
      return `<section><strong>${esc(items[0].name)}</strong>${items.map(measure).join('')}</section>`;
    }).join('');
  }
  const pause = data.active ? '' : !data.enabled ? L('AI별 기록을 멈췄어요.','AI tracking is paused.') :
    !data.recording ? L('전체 자동 기록이 꺼져 있어요.','Auto-recording is off.') :
      L('지금은 기록하지 않아요. 앱 AI 자동 참고 설정을 확인해 주세요.','Tracking is inactive. Check automatic references.');
  return `<div class="rms-models">
    ${pause?`<p class="rms-paused">${pause}</p>`:''}
    <p>${L('홈과 첫 그림에서 최근 90일 동안 저장한 결과예요. 초안은 레미니크가 보완하기 전, 그림은 보정 전 원본을 살펴봐요.',
      'Saved from Home and First picture in the last 90 days. Drafts are checked before assistance and images before edits.')}</p>
    ${stage('draft',L('요청을 문장으로 옮길 때','Writing the prompt'))}
    ${data.active && data.items.some(row=>row.stage==='draft' && row.trend==='check')?
      `<p>${L('다음에 같은 AI가 초안을 쓸 때 이번에도 필요한 조건이라면 한 번 더 짚어줘요.',
        'When this writer is used again, relevant checks get an extra reminder in the same request.')}</p>`:''}
    ${stage('render',L('그림에 색을 표현할 때','Rendering the image'))}
    ${data.active && data.items.some(row=>row.stage==='render' && row.trend==='check')?
      `<p>${L('‘한 가지 제안’을 켜면 이런 조건에 꾸준히 맞았던 다른 설치 모델이 있을 때 선택할 수 있어요.',
        'With “Suggest one idea” on, you may be offered another installed model with a consistent record for those targets.')}</p>`:''}
    ${data.items.length?`<p>${L('판단이 어려운 결과는 빼고, 사흘 이상 기록이 쌓이면 경향을 보여줘요. 항목마다 기록이 있는 최근 7일을 하루씩 비교해요.',
      'Trends use up to seven days with clear evidence, starting at three days. Unclear results are left out.')}</p>
    <p>${L('그림은 화면 전체의 색을 측정해요. 작품의 완성도나 내 만족도를 뜻하지 않아요. 구독 AI는 서비스별로 모아요.',
      'Whole-image color measurements do not rate quality or satisfaction. Subscription results are grouped by provider.')}</p>`:
    `<p>${data.hasRecords?L('현재 표시할 수 있는 항목이 없어요.','No visible checks right now.'):
      L('아직 기록이 없어요. 홈에서 “따뜻한 색감의 세로 포스터”처럼 요청해 보세요.','No checks yet. Try “a vertical poster with warm colors” in Home.')}</p>`}
    ${data.hasRecords?`<button type="button" data-log="forget">${L('AI별 기록 지우기','Clear AI history')}</button>`:''}
  </div>`;
}
