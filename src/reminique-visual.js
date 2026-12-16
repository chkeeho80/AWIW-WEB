const colors={
  warmPalette:['따뜻한 색이 많아요','Mostly warm colors'],coolPalette:['차가운 색이 많아요','Mostly cool colors'],
  mixed:['따뜻한 색과 차가운 색이 섞여 있어요','Warm and cool colors together'],
  neutral:['무채색에 가까워요','Mostly neutral colors'],unclear:['이 그림의 대표색','Main colors'],
};
const textures={
  smooth:['넓고 매끈한 색면','Broad, smooth areas'],dense:['촘촘한 선과 질감','Dense edges and texture'],
  moderate:['색면과 세부 묘사가 섞인 화면','A mix of smooth and detailed areas'],unclear:['질감 판단 보류','Texture unclear'],
};
const moods={
  lowKey:['어두운 톤이 주는 묵직한 인상','Dark tones suggest a weighty mood'],
  airy:['밝고 부드러운 빛이 주는 가벼운 인상','Soft brightness gives a sense of airiness'],
  vivid:['선명한 색과 강한 대비가 주는 생동감','Rich color and contrast suggest energy'],
  quiet:['낮은 채도와 약한 대비가 주는 차분함','Muted color and low contrast suggest quiet'],
  dramatic:['큰 명암 차이가 주는 극적인 인상','Strong contrast suggests drama'],
  unclear:['색과 명암만으로 분위기를 판단하기 어려워요','The mood is unclear from tone and color alone'],
};
const terms={
  style:['화풍','Style'],lighting:['조명','Lighting'],framing:['구도','Framing'],mood:['분위기','Atmosphere'],
  photograph:['사진풍','Photographic'],painting:['회화풍','Painterly'],illustration:['일러스트','Illustration'],
  linework:['선화','Line art'],pixelArt:['픽셀 아트','Pixel art'],render:['3D 렌더풍','3D render'],abstract:['추상','Abstract'],
  backlit:['역광','Backlit'],sideLit:['측면광','Side light'],frontLit:['정면광','Front light'],
  diffuse:['부드러운 확산광','Diffuse light'],silhouette:['실루엣','Silhouette'],
  closeUp:['클로즈업','Close-up'],medium:['중간 거리','Medium shot'],wide:['넓은 장면','Wide shot'],overhead:['내려다보는 구도','Overhead'],
  calm:['차분함','Calm'],lively:['활기참','Lively'],dreamy:['몽환적','Dreamy'],tense:['긴장감','Tense'],somber:['무거움','Somber'],
};
const places=[
  ['왼쪽 위','Upper left'],['위쪽 중앙','Upper middle'],['오른쪽 위','Upper right'],
  ['왼쪽 중앙','Middle left'],['정중앙','Center'],['오른쪽 중앙','Middle right'],
  ['왼쪽 아래','Lower left'],['아래쪽 중앙','Lower middle'],['오른쪽 아래','Lower right'],
];
const rows=[['위쪽','Top'],['가운데 가로줄','Middle row'],['아래쪽','Bottom']];
const columns=[['왼쪽','Left'],['가운데 세로줄','Middle column'],['오른쪽','Right']];
function regionName(cells) {
  const [first,second]=cells;
  if (cells.length===1) return places[first];
  if (cells.length===3) return second===first+1?rows[first/3]:columns[first];
  return ['뚜렷하지 않음','No clear peak'];
}

export function renderVisual(panel,data,{id,signal,esc,L}) {
  if (data.status!=='ready') {
    panel.innerHTML=`<h3>${L('시각 분석','Visual analysis')}</h3><p>${data.status==='sparse'?
      L('분석할 수 있는 불투명한 영역이 너무 작아요.','Too few opaque pixels to analyze.') :
      L('이 파일은 분석하기 어려워요. 정지 이미지 한 장을 선택해 주세요.','Choose a supported still image to analyze.')}</p>`;
    return;
  }
  const {palette,layout,contrast}=data;
  const metric=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const grid=(values,at,title)=>`<div class="rm-region">
    <div aria-hidden="true">${values.map((v,i)=>`<i class="${at.includes(i)?'is-peak':''}" style="--density:${v==null?0:Math.max(0.06,Math.min(1,v/100))}"></i>`).join('')}</div>
    <div>${title}<strong>${L(...regionName(at))}</strong></div></div>`;
  const levels=contrast<=36?L('부드러움','Soft'):contrast>=62?L('강함','Strong'):L('보통','Moderate');
  const button=L('로컬 AI로 더 보기','Interpret locally');
  panel.innerHTML=`<div class="rm-visual">
    <h3>${L(...colors[data.temperature])}</h3>
    <div class="rm-swatches">${palette.map((c,i)=>{
      const label=esc(c.hex)+' · '+c.percent+'%';
      return `<button type="button" data-swatch="${i}" style="flex-grow:${c.percent};background-color:${esc(c.hex)}" title="${label}" aria-label="${L('색상 복사','Copy color')} ${label}"></button>`;
    }).join('')}</div>
    <p class="rm-color-note" role="status">${L('색을 누르면 색상 코드를 복사해요.','Select a color to copy its hex code.')}</p>
    <dl>${metric(L('평균 밝기','Brightness'),data.brightness+'%')}${metric(L('평균 채도','Saturation'),data.saturation+'%')}${metric(L('명암 대비','Contrast'),levels)}</dl>
    <div class="rm-tones" aria-hidden="true">${data.histogram.map((v,i)=>`<i style="height:${Math.max(3,v)}%;opacity:${.26+i*.047}"></i>`).join('')}</div>
    <div class="rm-tone-label"><span>${L('어두움','Dark')}</span>${L('밝기 분포','Luminance distribution')}<span>${L('밝음','Light')}</span></div>
    <div class="rm-regions">
      ${grid(layout.lights,layout.bright,L('밝은 영역','Bright area'))}
      ${grid(layout.edges,layout.focus,L('색·명암 변화 집중','Concentration of detail'))}
    </div>
    <h4>${L('색과 질감에서 읽은 인상','Impression from color and texture')}</h4>
    <p>${L(...textures[data.surface])} · ${L(...moods[data.impression])}</p>
    <div class="rm-vision">
      <button type="button" data-interpret>${button}</button>
      <p role="status"></p>
    </div>
  </div>`;
  const note=panel.querySelector('.rm-color-note');
  for (const item of panel.querySelectorAll('[data-swatch]')) {
    const {hex,percent}=palette[Number(item.dataset.swatch)];
    const label=hex+' · '+percent+'%';
    const preview=()=>{note.textContent=label+' · '+L('눌러서 복사','Select to copy');};
    item.addEventListener('focus',preview);
    item.addEventListener('pointerenter',preview);
    item.addEventListener('click',async()=>{
      try {
        await navigator.clipboard.writeText(hex);
        note.textContent=label+' · '+L('복사했어요','Copied');
      } catch { note.textContent=label; }
    });
  }
  const local=panel.querySelector('.rm-vision'),trigger=local.querySelector('button'),hint=local.querySelector('p');
  const explain={
    ready:L('이 기기에서만 화풍·조명·구도·분위기를 추정해요.','Estimate style, lighting, framing and mood on this device.'),
    unavailable:L('기기에 준비된 비전 모델이 있어야 화풍과 조명을 더 읽을 수 있어요.','A local vision model is required for more detail.'),
    busy:L('로컬 AI가 다른 작업 중이에요. 잠시 후 다시 시도해 주세요.','Local AI is busy. Try again shortly.'),
    uncertain:L('이번 그림은 확실히 구분하기 어려워요.','The model could not tell with confidence.'),
    changed:L('그림이 바뀌었어요. 시각 분석을 다시 열어 주세요.','The picture changed. Reopen Visual analysis.'),
    failed:L('로컬 해석을 마치지 못했어요. 측정 결과는 그대로예요.','Interpretation failed. The measurements are still available.'),
  };
  trigger.hidden=data.vision==='unavailable';
  hint.textContent=explain[data.vision];
  trigger.addEventListener('click',async()=>{
    trigger.disabled=true;
    trigger.textContent=L('그림을 읽는 중…','Reading the image…');
    hint.textContent=L('다른 탭으로 이동하면 중단해요.','Switch tabs to cancel.');
    try {
      const response=await fetch('/api/reminique/picture-visual',{method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({asset:id,action:'interpret',revision:data.revision})});
      if (!response.ok && response.status!==409) throw new Error();
      const result=response.status===409 ? {status:'changed'} : await response.json();
      if (signal.aborted) return;
      if (result.status==='interpreted') {
        const rows=Object.entries(result.labels).map(([field,value])=>metric(L(...terms[field]),L(...terms[value]))).join('');
        local.innerHTML=`<h4>${L('로컬 AI의 해석','Local AI interpretation')}</h4><dl>${rows}</dl>
          <p>${L('그림에서 추정한 인상이에요.','These are visual estimates.')}</p>`;
        panel.scrollTop=panel.scrollHeight;
        return;
      }
      hint.textContent=explain[result.status]||explain.failed;
      if (result.status==='changed') trigger.hidden=true;
    } catch {
      if (!signal.aborted) hint.textContent=explain.failed;
    } finally {
      trigger.disabled=false;
      trigger.textContent=button;
    }
  });
}
