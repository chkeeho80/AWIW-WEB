import { FAMILY_DESCRIPTIONS } from './model-families.js';

const verdict = {
  matched:['기록된 모델을 모두 보유하고 있어요','All recorded models are in your library'],
  partial:['확인이 더 필요한 모델이 있어요','Some models still need checking'],
  conflict:['서로 다른 모델 계열이 섞여 있어요','These models belong to different families'],
  unknown:['모델 정보가 남아 있지 않아요','No model information was recorded'],
  unreadable:['생성 기록을 읽지 못했어요','Could not read the generation data'],
};
const evidence = {
  exact:['해시 일치','Hash match'], resource:['자산 정보 일치','Resource match'], linked:['직접 연결','Your link'],
  missing:['보유 목록에서 못 찾음','Not found in library'], ambiguous:['여러 파일 일치','Multiple matches'],
  candidate:['후보만 발견','Possible match'], unchecked:['보유 상태 확인 필요','Check availability'],
  refused:['연결 보류','Link declined'], unknown:['확인 불가','Unverified'],
};
const roles = {
  speed:['생성 가속','Faster sampling'], subject:['인물·캐릭터','Subject or character'],
  pose:['자세·구도','Pose or framing'], outfit:['의상','Clothing'], light:['빛·그림자','Light and shadow'],
  scene:['배경·풍경','Scenery'], detail:['질감·디테일','Texture and detail'], style:['화풍','Art style'],
};

function render(panel,data,esc,L) {
  const {resources,settings,status,width,height,postprocessed}=data;
  const title=row=>row.group==='loras' ? 'LoRA' : row.group==='checkpoints' ? 'Checkpoint' :
    row.group==='diffusion' ? 'Diffusion' : L('모델','Model');
  const strength=row=>row.strength ? ` · ${row.strength.model}${row.strength.clip ? ' / CLIP '+row.strength.clip : ''}` : '';
  const describe=row=>{
    const family=FAMILY_DESCRIPTIONS[row.family];
    const role=row.role==='base' ? L('이미지의 기본 표현을 결정하는 모델','Primary rendering model') :
      row.role ? L('이름·메타데이터로 추정 · ','Inferred from name or metadata · ')+L(...roles[row.role]) :
        L('기록만으로 역할을 알기 어려워요','No clear role in the metadata');
    const hint=(label,text)=>text ? `<p>${label} <span>${esc(text)}</span></p>` : '';
    const alternative=row.alternatives[0];
    const sameName=row.file && row.file.replace(/\.(safetensors|ckpt|pt|bin|gguf)$/i,'')===row.name;
    return `<li class="${row.file?'is-owned':''}">
      <div><span>${title(row)}${esc(strength(row))}${family?' · '+esc(family):''}</span><em>${L(...evidence[row.state])}</em></div>
      <strong>${esc(sameName?row.file:row.name||row.file||L('이름 미기록','Unnamed'))}</strong>
      ${!sameName && row.file!==row.name?hint(L('보유 파일','Local file'),row.file):''}
      <p>${role}</p>
      ${hint(L('모델의 트리거 단어','Model trigger words'),row.triggers.join(', '))}
      ${row.shared?`<p class="rm-shared">${L('같은 기본 모델과 함께 확인된 다른 이미지 '+row.shared+'장','Paired with this base in '+row.shared+' other images')}</p>`:''}
      ${hint(L('확인할 파일','Check files'),row.possible.join(' · '))}
      ${alternative?hint(L('대체 후보','Possible alternatives')+' · '+esc(FAMILY_DESCRIPTIONS[alternative.family])+
        (row.group==='loras'?L(' / 유사 역할',' / similar role'):''),row.alternatives.map(item=>item.file).join(' · ')):''}
    </li>`;
  };
  const baseCount=resources.filter(r=>['checkpoints','diffusion'].includes(r.group)).length;
  const notes=[];
  if (status==='matched') notes.push(L('보유 파일로 재현을 시도할 수 있어요. 같은 결과가 보장되지는 않아요.','You can try these local files. Results may vary.'));
  if (status==='unknown') notes.push(L('이 그림에 저장된 생성 기록에서 모델과 LoRA를 찾지 못했어요.','No model or LoRA references were found in this picture.'));
  if (status==='conflict') notes.push(L('함께 쓰기 전에 호환성을 확인해 주세요.','Check compatibility before combining them.'));
  if (resources.length && !baseCount) notes.push(L('기본 모델을 확인하지 못했어요.','The base model is unknown.'));
  if (baseCount>1) notes.push(L('기본 모델이 여러 개라서 적용 순서를 알 수 없어요.','Multiple base models were recorded. Their order is unknown.'));
  if (resources.some(r=>r.alternatives.length)) notes.push(L('대체 후보는 같은 계열에서 골랐어요. 호환성은 확인이 필요해요.','Alternatives share a family. Compatibility is unverified.'));
  if (postprocessed) notes.push(L('후처리된 그림이라 생성 당시 크기와 다를 수 있어요.','Post-processing may have changed the image size.'));
  const matched=resources.filter(r=>r.file).length;
  panel.innerHTML=`<h3>${L(...verdict[status])}</h3>
    ${notes.map(text=>`<p>${text}</p>`).join('')}
    ${resources.length?`<h4>${L('보유 자산','In your library')} <span>${matched} / ${resources.length}</span></h4>
      <ol>${resources.map(describe).join('')}</ol>`:''}
    <h4>${L('기록된 생성 설정','Recorded settings')}
      ${settings.length?`<button type="button" data-copy-settings>${L('설정 복사','Copy settings')}</button>`:''}
    </h4>
    ${settings.length?`<dl>${settings.map(item=>`<div><dt>${esc(item.label)}</dt><dd>${esc(item.value)}</dd></div>`).join('')}</dl>`:
      `<p>${L('저장된 설정이 없어요.','No settings were recorded.')}</p>`}
    ${width&&height?`<p>${L('현재 이미지','Current image')} · ${esc(String(width))} × ${esc(String(height))} px</p>`:''}`;
  const copy=panel.querySelector('[data-copy-settings]');
  copy?.addEventListener('click',async()=>{
    const lines=settings.map(item=>item.label+': '+item.value);
    try {
      await navigator.clipboard.writeText(lines.join(', '));
      copy.textContent=L('복사했어요','Copied');
    } catch { copy.textContent=L('복사 실패 · 재시도','Retry copy'); }
  });
}

export function mountPictureKnowledge({stage,id,signal,esc,L,linked}) {
  const links=stage.querySelector('.rm-links');
  const side=document.createElement('div');
  side.className='rm-picture-info';
  side.innerHTML=`<nav aria-label="${L('이미지 정보','Picture information')}">
    <button type="button" data-connections>${L('작업 연결','Connections')}</button>
    <button type="button" data-knowledge>${L('제작 정보','How it was made')}</button></nav>
    <div class="rm-knowledge" tabindex="0"></div>`;
  stage.append(side);
  side.append(links);
  const panel=side.querySelector('.rm-knowledge');
  const info=side.querySelector('[data-knowledge]'), back=side.querySelector('[data-connections]');
  let pending=false;
  async function read() {
    if (pending || signal.aborted) return;
    pending=true;
    panel.textContent=L('보유한 모델과 대조하고 있어요…','Checking your model library…');
    try {
      const response=await fetch('/api/reminique/picture-knowledge',{method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({asset:id})});
      if (!response.ok) throw new Error();
      const data=await response.json();
      if (!signal.aborted) render(panel,data,esc,L);
    } catch {
      if (!signal.aborted) {
        panel.innerHTML=`<p>${L('지금은 제작 정보를 확인할 수 없어요.','Could not check this picture right now.')}</p>
          <button type="button">${L('다시 확인','Try again')}</button>`;
        panel.querySelector('button').addEventListener('click',read);
      }
    } finally { pending=false; }
  }
  function show(knowledge) {
    links.hidden=knowledge;
    panel.hidden=!knowledge;
    stage.classList.toggle('rm-reading',knowledge);
    info.setAttribute('aria-pressed',String(knowledge));
    back.setAttribute('aria-pressed',String(!knowledge));
    if (knowledge) void read();
  }
  info.addEventListener('click',()=>show(true));
  back.addEventListener('click',()=>show(false));
  show(!linked);
}
