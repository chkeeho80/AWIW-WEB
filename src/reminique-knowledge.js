import { FAMILY_DESCRIPTIONS } from '../shared/model-families.js';
import { visualRecipe, reuseLabel, incompatible, recordedStrength } from './reminique-visual-recipe.js';
import { renderVisual } from './reminique-visual.js';
import { exampleNote } from './reminique-examples.js';
import { openRecommendedPair } from './reminique-pair-draft.js';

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

const stages = {
  edit:['이미지 편집','Image edit'], resize:['크기 변경','Resize'], rotate:['회전','Rotate'],
  crop:['자르기','Crop'], flip:['뒤집기','Flip'], adjust:['톤 조정','Adjust tone'],
  photo:['사진 보정','Photo adjustments'], stamp:['서명 추가','Signature'], hdr:['HDR 변환','HDR conversion'],
  detail:['디테일 보정','Detail refinement'], upscale:['확대','Upscale'],
  blend:['확대본 혼합','Blend upscaled copy'], sharpen:['선명도 보정','Sharpen'],
  grain:['필름 입자','Film grain'], lut:['LUT 적용','Apply LUT'], color:['색 보정','Color correction'],
};

const editFields={
  exposure:['노출','Exposure'],brightness:['밝기','Brightness'],contrast:['대비','Contrast'],
  highlights:['하이라이트','Highlights'],shadows:['그림자','Shadows'],temperature:['색온도','Temperature'],
  tint:['색조','Tint'],saturation:['채도','Saturation'],vibrance:['생동감','Vibrance'],
  sharpness:['선명도','Sharpness'],vignette:['비네트','Vignette'],
};
const adoptionStates={
  confirmed:['직접 지정한 최종본','Confirmed final'],
  supported:['직접 고르고 다시 쓴 버전','Picked and reused'],
  picked:['비교에서 고른 버전','Picked in comparison'],
  reused:['다른 작업에 쓴 버전','Reused in another work'],
  mixed:['여러 버전을 사용했어요','Multiple versions in use'],
  incomplete:['일부 기록만 확인했어요','Partial history'],
  open:['최종본 미지정','No final chosen'],
};

function mountEditMemory(box,id,signal,esc,L) {
  if (!box) return;
  const field=key=>L(...(editFields[key]||stages[key]));
  const request=async(action,token)=>{
    const response=await fetch('/api/reminique/picture-adoption',{method:'POST',signal,cache:'no-store',
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({asset:id,action,token})});
    if (!response.ok) throw new Error();
    return response.json();
  };
  const version=(v,current,final=false)=>{
    const labels=[];
    if (current) labels.push(L('현재 그림','Current image'));
    if (final) labels.push(L('최종본','Final'));
    if (v.picked) labels.push(L('직접 선택','Picked'));
    if (v.reused) labels.push(L('재사용','Reused'));
    if (v.favorite) labels.push(L('즐겨찾기','Favorite'));
    if (v.inferred) labels.push(L('추정 경로','Inferred link'));
    if (v.correction) labels.push(L('레미 보정','Reminique correction'));
    const changes=v.adjustments.map(({key,delta})=>field(key)+(delta>0?' ↑':' ↓'));
    const edits=v.steps.filter(s=>!changes.length||!['photo','adjust','edit'].includes(s)).map(field);
    const caption=[...labels,...edits,...changes].join(' · ')||L('원본','Source');
    const tile=`<img alt="" loading="lazy" src="/api/gallery/images/${encodeURIComponent(v.id)}/thumbnail"><span>${esc(caption)}</span>`;
    return current?`<div aria-current="step">${tile}</div>`:`<button type="button" data-pair-example="${esc(v.id)}">${tile}</button>`;
  };
  async function load() {
    const data=await request('read');
    if (signal.aborted) return;
    const confirmed=data.state==='confirmed',clear=confirmed&&data.chosen===id;
    const route=new Map(data.steps.map(v=>[v.id,v]));
    const others=data.evidence.filter(v=>!route.has(v.id));
    const outside=!route.has(id)&&!others.some(v=>v.id===id);
    const action=clear?L('최종본 지정 해제','Clear final choice'):confirmed?
      L('이 그림으로 최종본 변경','Replace final with this version'):L('이 그림을 최종본으로 지정','Set this version as final');
    const heading=data.chosen===id&&confirmed?L('현재 그림이 최종본이에요','This is the final version'):
      L(...adoptionStates[data.state]);
    box.innerHTML=`<h4>${L('편집 흐름','Edit history')}<span>${data.total}${L('개 버전',' versions')}</span></h4>
      <p>${heading}</p>
      ${data.depth>route.size?`<small>${L('마지막 12단계','Last 12 steps')}</small>`:''}
      <div class="rm-edit-route">${data.steps.map(v=>version(v,v.id===id,confirmed&&v.id===data.chosen)).join('')}</div>
      ${others.length?`<p>${L('함께 사용한 버전','Other versions used')}</p><div class="rm-edit-route">${others.map(v=>version(v,v.id===id)).join('')}</div>`:''}
      ${data.repeated.length?`<p>${L('이 작품에서 반복한 수정','Repeated edits in this work')} · ${data.repeated.map(x=>field(x.field)+' × '+x.count).join(' · ')}</p>`:''}
      ${outside?`<div class="rm-edit-route">${version(data.current,true)}</div>`:''}
      <button type="button" data-edit-confirm>${action}</button>
      <p>${L('레미의 기억에만 반영해요. 파일은 그대로 남아요.','Only updates memory. All files stay in place.')}</p>`;
    box.hidden=false;
    const button=box.querySelector('[data-edit-confirm]');
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try {
        await request(clear?'clear':'confirm',data.token);
        await load();
      } catch {
        if (signal.aborted) return;
        box.textContent=L('그림 정보를 다시 열어 현재 선택을 확인해 주세요.','Reopen picture info to check the current selection.');
      }
    });
  }
  load().catch(()=>{}); // Optional, including while recording is off.
}

function productionPath(link,esc,L) {
  if (!link) return '';
  const {role,peer,original,processed,steps,recorded}=link;
  const open=recorded
    ? (role==='processed' ? L('편집 전 그림 보기','View source image') : L('편집한 그림 보기','View edited image'))
    : role==='processed' ? L('원본 후보 보기','View possible original') : L('후처리본 후보 보기','View possible edit');
  const point=(key,title,size)=>`<span${role===key?' aria-current="step"':''}>${title} · ${esc(size.join(' × '))}${role===key?' · '+L('현재','Current'):''}</span>`;
  return `<section class="rm-production">
    <h4>${L('제작 과정','Production steps')}<span>${recorded ? L('편집 기록','Edit history') : L('추정','Inferred')}</span></h4>
    <div class="rm-production-path">
      ${point('original',recorded ? L('편집 전','Before edit') : L('원본','Original'),original)}
      <small>${steps.map(step=>L(...stages[step])).join(' → ')}</small>
      ${point('processed',L('후처리본','Processed'),processed)}
    </div>
    <button type="button" data-pair-example="${esc(peer)}">
      <img alt="" loading="lazy" src="/api/gallery/images/${encodeURIComponent(peer)}/thumbnail">
      <span>${open} →</span>
    </button>
    ${recorded ? '' : `<p>${L('생성 설정과 처리 순서가 일치하는 그림을 찾았어요.','This picture matches the recorded settings and processing path.')}</p>`}
  </section>`;
}

function render(panel,data,esc,L,id,signal) {
  const {resources,settings,status,width,height,postprocessed}=data;
  const title=row=>row.group==='loras' ? 'LoRA' : row.group==='checkpoints' ? 'Checkpoint' :
    row.group==='diffusion' ? 'Diffusion' : L('모델','Model');
  const strength=row=>row.strength ? ' · '+recordedStrength(row.strength,L) : '';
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
      ${row.external?`<p><span>${esc(exampleNote(row.external,L))}</span></p>`:''}
      ${row.shared?`<p class="rm-shared">${L('같은 기본 모델과 함께 확인된 다른 이미지 '+row.shared+'장','Paired with this base in '+row.shared+' other images')}</p>`:''}
      ${hint(L('확인할 파일','Check files'),row.possible.join(' · '))}
      ${alternative?hint(L('대체 후보','Possible alternatives')+' · '+esc(FAMILY_DESCRIPTIONS[alternative.family])+
        (row.group==='loras'?L(' / 유사 역할',' / similar role'):''),row.alternatives.map(item=>item.file).join(' · ')):''}
    </li>`;
  };
  const baseCount=resources.filter(r=>['checkpoints','diffusion'].includes(r.group)).length;
  const notes=[];
  if (status==='matched') notes.push(resources.some(r=>r.strength && !r.strength.clip)
    ? L('CLIP 강도가 빠진 항목이 있어 조합과 수치는 참고용으로 보여드려요.',
        'Some CLIP weights are missing. The combination and weights are for reference only.')
    : L('보유 파일로 재현을 시도할 수 있어요. 같은 결과가 보장되지는 않아요.','You can try these local files. Results may vary.'));
  if (status==='unknown') notes.push(L('이 그림에 저장된 생성 기록에서 모델과 LoRA를 찾지 못했어요.','No model or LoRA references were found in this picture.'));
  if (status==='conflict') notes.push(L('함께 쓰기 전에 호환성을 확인해 주세요.','Check compatibility before combining them.'));
  if (resources.length && !baseCount) notes.push(L('기본 모델을 확인하지 못했어요.','The base model is unknown.'));
  if (baseCount>1) notes.push(L('기본 모델이 여러 개라서 적용 순서를 알 수 없어요.','Multiple base models were recorded. Their order is unknown.'));
  if (resources.some(r=>r.alternatives.length)) notes.push(L('대체 후보는 같은 계열에서 골랐어요. 호환성은 확인이 필요해요.','Alternatives share a family. Compatibility is unverified.'));
  if (postprocessed) notes.push(L('후처리된 그림이라 생성 당시 크기와 다를 수 있어요.','Post-processing may have changed the image size.'));
  const matched=resources.filter(r=>r.file).length;
  const facts=items=>items.length?`<dl>${items.map(item=>`<div><dt>${esc(item.label)}</dt><dd>${esc(item.value)}</dd></div>`).join('')}</dl>`:'';
  const {recovery}=data;
  panel.innerHTML=`<h3>${L(...verdict[status])}</h3>
    ${notes.map(text=>`<p>${text}</p>`).join('')}
    ${data.edits?.length||data.production?'<section class="rm-edit-memory" aria-live="polite" hidden></section>':''}
    ${(data.edits||[]).map(item=>productionPath(item,esc,L)).join('')}
    ${productionPath(data.production,esc,L)}
    ${resources.length?`<h4>${L('보유 자산','In your library')} <span>${matched} / ${resources.length}</span></h4>
      <ol>${resources.map(describe).join('')}</ol>`:''}
    <h4>${L('기록된 생성 설정','Recorded settings')}
      ${settings.length?`<button type="button" data-copy-settings>${L('설정 복사','Copy settings')}</button>`:''}
    </h4>
    ${facts(settings)||
      `<p>${L('저장된 설정이 없어요.','No settings were recorded.')}</p>`}
    ${recovery?`<h4>${L('워크플로에서 찾은 복구 후보','Candidate from the saved workflow')}
        <button type="button" data-show-prompt aria-expanded="false">${L('문장 보기','Show prompt')}</button></h4>
      <p>${L('저장 단계까지 이어진 생성 기록이에요. 최종 그림에 쓰인 문장이나 설정과 다를 수 있어요.','One render led to a save step. The final picture may use a different prompt or settings.')}</p>
      <p data-recovered hidden dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere"></p>
      ${facts(recovery.settings)}`:''}
    ${width&&height?`<p>${L('현재 이미지','Current image')} · ${esc(String(width))} × ${esc(String(height))} px</p>`:''}`;
  if (data.edits?.length || data.production) mountEditMemory(panel.querySelector('.rm-edit-memory'),id,signal,esc,L);
  const show=panel.querySelector('[data-show-prompt]');
  show?.addEventListener('click',async()=>{
    const prompt=panel.querySelector('[data-recovered]');
    if (!prompt.hidden) {
      prompt.hidden=true;
      prompt.textContent='';
      show.textContent=L('문장 보기','Show prompt');
      show.setAttribute('aria-expanded','false');
      return;
    }
    show.disabled=true;
    try {
      const response=await fetch('/api/reminique/picture-knowledge',{method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({asset:id,action:'preview',revision:recovery.revision})});
      if (!response.ok) throw new Error();
      const result=await response.json();
      if (signal.aborted) return;
      prompt.textContent=result.prompt;
      prompt.hidden=false;
      show.setAttribute('aria-expanded','true');
      show.textContent=L('문장 닫기','Hide prompt');
    } catch {
      if (!signal.aborted) show.textContent=L('확인 실패 · 다시 보기','Unavailable · Retry');
    } finally { show.disabled=false; }
  });
  const copy=panel.querySelector('[data-copy-settings]');
  copy?.addEventListener('click',async()=>{
    const lines=settings.map(item=>item.label+': '+item.value);
    try {
      await navigator.clipboard.writeText(lines.join(', '));
      copy.textContent=L('복사했어요','Copied');
    } catch { copy.textContent=L('복사 실패 · 재시도','Retry copy'); }
  });
}

function renderNearby(panel,match,esc,L,transfer) {
  if (!match) return;
  const block=document.createElement('div');
  block.className='rm-nearby';
  if (panel.firstElementChild?.hasAttribute('data-unknown-base')) panel.append(block);
  else panel.prepend(block);
  const title=L('비슷한 그림에서 찾은 조합','Pairing from similar pictures');
  if (match.status!=='found') {
    const needed=match.status==='needed';
    const explanation=needed ? L('이 그림을 분석하면 보유한 그림과 비교할 수 있어요.','Analyze this picture to compare it with your library.') :
      match.status==='start' ? L('자산 지식에서 비교할 다른 그림을 먼저 분석해 주세요.','Analyze more pictures in Asset knowledge to compare them.') :
      L('가까운 그림에서 확인된 보유 모델과 LoRA 조합이 없어요.','No verified local model and LoRA pair in the closest pictures.');
    block.innerHTML=`<h4>${L('비슷한 그림으로 찾기','Compare pictures')}</h4><p>${explanation}</p>
      <button type="button" ${needed?'data-index-pair':'data-open-assets'}>${needed ? L('이 그림 분석하고 비교','Analyze and compare') : L('자산 지식 열기','Open asset knowledge')} ↗</button>`;
    return;
  }
  const {examples,base,file,selected,references}=match;
  const reasons=[L(`두 파일을 함께 쓴 작품 ${examples.length}개`,`Both files appear in ${examples.length} ${examples.length===1?'work':'works'}`)];
  if (selected) reasons.push(L(`즐겨찾기하거나 직접 고른 작품 ${selected}개`,`${selected} favorited or picked`));
  if (references) reasons.push(L(`저장한 작업에 참조한 작품 ${references}개`,`${references} used as references`));
  block.innerHTML=`<h4>${title}<button type="button" data-copy-pair>${L('파일명 복사','Copy names')}</button></h4>
    <div class="rm-examples">${examples.map((key,i)=>`<button type="button" data-pair-example="${esc(key)}"
      aria-label="${L('비교 그림 제작 정보 보기','View example details')} ${i+1}"><img alt="" src="/api/gallery/images/${encodeURIComponent(key)}/thumbnail"></button>`).join('')}</div>
    <p>${reasons.join(' · ')}</p>
    <dl><dt>${L('기본 모델','Base model')}</dt><dd>${esc(base)} · ${esc(FAMILY_DESCRIPTIONS[match.family])}</dd><dt>LoRA</dt><dd>${esc(file)}</dd></dl>
    ${visualRecipe(match.example,transfer,esc,L)}
    <p>${L('위 그림을 누르면 해당 그림의 제작 정보를 볼 수 있어요.','Select an example to see how it was made.')}</p>`;
  const copy=block.querySelector('[data-copy-pair]');
  copy.addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText(base+'\n'+file);
      copy.textContent=L('복사했어요','Copied');
    } catch { copy.textContent=L('다시 복사','Retry'); }
  });
}

function renderCombinations(panel,data,esc,L) {
  const messages={
    paused:L('기억 기록이나 관련 참고 설정이 꺼져 있어 조합 추천을 쉬고 있어요.','Recommendations are paused by your memory or reference settings.'),
    base:L('기본 모델 하나와 그 계열을 확인해야 조합을 찾을 수 있어요. 제작 정보에서 연결 상태를 확인해 주세요.','To find combinations, I need one verified base model with a known family. Check how it was made.'),
    conflict:L('여러 계열이 섞여 있어 함께 쓸 LoRA를 고르기 어려워요.','This picture mixes model families, so I can’t suggest a pairing.'),
    empty:L('같은 계열의 보유 LoRA 중 추천할 파일을 찾지 못했어요.','I couldn’t find a suitable local LoRA from this family.'),
  };
  if (messages[data.status]) {
    panel.innerHTML=data.status==='base' && data.nearby ?
      `<p data-unknown-base>${L('원본의 기본 모델은 확인되지 않았어요. 비교 그림의 조합은 참고용이에요.','The original base model is unknown. Examples are for reference only.')}</p>` :
      `<h3>${L('조합 추천','LoRA pairings')}</h3><p>${messages[data.status]}</p>`;
    return;
  }
  const {familiar,discovery}=data;
  const role=item=>roles[item.role] ? L(...roles[item.role]) : '';
  const file=(item,slot)=>`<div class="rm-pair-file"><strong>${esc(item.file)}</strong>
    <button type="button" data-copy-lora="${slot}">${L('파일명 복사','Copy name')}</button></div>`;
  const details=[];
  if (familiar) {
    details.push(L(`같은 기본 모델과 함께 쓴 다른 작품 ${familiar.pictures}개`,`Paired with this base in ${familiar.pictures} other ${familiar.pictures===1?'work':'works'}`));
    if (familiar.selected) details.push(L(`그중 즐겨찾기하거나 직접 고른 작품 ${familiar.selected}개`,`${familiar.selected} favorited or picked`));
    if (familiar.references) details.push(L(`저장한 작업에 참조한 작품 ${familiar.references}개`,`${familiar.references} used as references`));
  }
  const first=familiar?.selected ? L('직접 고른 그림의 조합','From your selections') :
    familiar?.references ? L('작업에 참조한 조합','From your references') : L('자주 함께 등장한 조합','Frequently paired');
  const why=discovery && (discovery.similar ?
    L(`${role(discovery)} 역할을 비슷하게 해 줄 수 있어요. 같은 역할의 LoRA 대신 하나만 바꿔 보세요.`,
      `Try swapping one LoRA with a similar role. This one may affect ${role(discovery).toLowerCase()}.`) :
    L(`${role(discovery)}에 변화를 줄 수 있어요. 기본 모델에 이 LoRA 하나만 더해 비교해 보세요.`,
      `It may change ${role(discovery).toLowerCase()}. Compare it with the base model alone.`));
  panel.innerHTML=`<div class="rm-pairs">
    ${data.nearby?.status==='found' ? '' : `<p>${L('기본 모델','Base model')} · ${esc(FAMILY_DESCRIPTIONS[data.family])}</p>
    <h3>${esc(data.base)}</h3>`}
    <h4>${data.samePair?L('이 조합의 전체 기록','History of this pairing'):first}${familiar?.present?`<span>${L('이 그림에도 사용','Also in this image')}</span>`:''}</h4>
    ${familiar ? (data.samePair?'':file(familiar,'familiar'))+`<p>${details.join(' · ')}</p>` :
      `<p>${L('다른 그림에서 반복되거나 직접 선택한 조합이 아직 없어요.','No repeated or selected pairing in other images yet.')}</p>`}
    <h4 class="rm-discovery">${L('새로운 시도','Try something new')}</h4>
    ${discovery ? file(discovery,'discovery')+`<p>${why}</p>
      <p>${L('보유 중이고, 확인한 이미지에서는 사용 기록을 찾지 못했어요.','It’s in your library. No use was found in the images checked.')}</p>` :
      `<p>${data.updating ? L('이미지 색인을 갱신하고 있어요. 잠시 후 다시 확인해 주세요.','The library is updating. Check again shortly.') :
        L('같은 계열에서 새로 권할 만한 LoRA를 찾지 못했어요.','No new LoRA to suggest from this family.')}</p>`}
    ${data.partial||data.limited||data.updating?`<p>${L('확인할 수 있는 일부 기록과 보유 자산만 비교했어요.','The comparison covers only part of your library and history.')}</p>`:''}
    <p class="rm-pair-note">${L('역할은 이름과 메타데이터로 추정했어요. 적용 전 호환성을 확인해 주세요.','Roles are inferred from names and metadata. Check compatibility before use.')}</p>
    </div>`;
  for (const button of panel.querySelectorAll('[data-copy-lora]')) {
    button.addEventListener('click',async()=>{
      try {
        await navigator.clipboard.writeText(data[button.dataset.copyLora].file);
        button.textContent=L('복사했어요','Copied');
      } catch { button.textContent=L('다시 복사','Retry'); }
    });
  }
}

function mountDraftButtons(panel,data,{id,signal,L}) {
  const changed=L('추천이나 실행 환경이 바뀌었어요. 조합 추천을 다시 열어 주세요.','Recommendations or your environment changed. Reopen Pairings.');
  const messages={
    changed,settings:incompatible(L),
    paused:L('조합 추천이 일시 중지됐어요.','Pairings are paused.'),
    environment:L('이미지 만들기에 사용할 Comfy 환경을 먼저 실행해 주세요.','Start the Comfy environment for Image Composer first.'),
    paths:L('이 기기에서 모델 폴더를 확인할 수 없어요.','Could not verify the local model folders.'),
    catalog:L('이 환경에서 해당 모델의 생성 설정을 사용할 수 없어요.','This image recipe is unavailable in this environment.'),
    components:L('필요한 보조 모델을 확인하지 못했어요.','Could not verify the required supporting models.'),
    base:L('이 환경에서 같은 기본 모델 파일을 확인하지 못했어요.','Could not match the exact base model in this environment.'),
    lora:L('이 환경에서 같은 LoRA 파일을 확인하지 못했어요.','Could not match the exact LoRA in this environment.'),
    busy:L('이미지 만들기의 진행 중인 작업을 확인한 뒤 다시 시도해 주세요.','Check the current image task and try again.'),
  };
  const buttons=[];
  for (const slot of ['nearby','example','familiar','discovery']) {
    const token=data.drafts?.[slot], reuse=slot==='example';
    const item=reuse?data.nearby:data[slot];
    if (!token || !item?.file) continue;
    const row=reuse ? panel.querySelector('[data-example-controls]') : slot==='nearby' ? panel.querySelector('.rm-nearby dl') :
      panel.querySelector(`[data-copy-lora="${slot}"]`)?.closest('.rm-pair-file');
    if (!row) continue;
    const box=document.createElement('div');
    box.className='rm-pair-draft';
    box.innerHTML=`<button type="button" data-pair-draft="${slot}">${reuse?reuseLabel(L):slot==='nearby' && item.example?L('기본 조합으로 열기','Open basic pairing'):L('이미지 만들기로','Open in Image Composer')} ↗</button>
      <span role="status">${L('새 작업에서 편집 · 자동 생성 안 함','Editable new draft · No automatic generation')}</span>`;
    if (reuse) row.append(box);
    else row.after(box);
    const button=box.querySelector('button'),status=box.querySelector('span');
    buttons.push(button);
    button.addEventListener('click',async()=>{
      if (signal.aborted || button.disabled) return;
      for (const item of buttons) item.disabled=true;
      status.textContent=L('실행 환경과 파일을 확인하고 있어요…','Checking the environment and files…');
      try {
        const response=await fetch('/api/reminique/picture-draft',{method:'POST',signal,cache:'no-store',
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({asset:id,slot,token})});
        const result=await response.json();
        if (signal.aborted) return;
        if (!response.ok || result.status!=='ready') {
          status.textContent=messages[result.status]||changed;
          return;
        }
        const title=L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120);
        const opened=await openRecommendedPair({settings:result.settings,environment:result.environment,title,changedMessage:changed,signal});
        if (opened) panel.closest('dialog')?.close();
        else status.textContent=messages.busy;
      } catch {
        if (!signal.aborted) status.textContent=L('새 작업을 열 수 없어요. 다시 시도해 주세요.','Could not open a new draft. Try again.');
      } finally {
        for (const item of buttons) item.disabled=false;
      }
    });
  }
}

export function mountPictureKnowledge({stage,id,signal,esc,L,linked,tab,onTab}) {
  const links=stage.querySelector('.rm-links');
  const side=document.createElement('div');
  side.className='rm-picture-info';
  side.innerHTML=`<nav aria-label="${L('이미지 정보','Picture information')}">
    <button type="button" data-connections>${L('작업 연결','Connections')}</button>
    <button type="button" data-knowledge>${L('제작 정보','How it was made')}</button>
    <button type="button" data-combinations>${L('조합 추천','Pairings')}</button>
    <button type="button" data-visual>${L('시각 분석','Visual analysis')}</button></nav>
    <div class="rm-knowledge" tabindex="0"></div>`;
  stage.append(side);
  side.append(links);
  const panel=side.querySelector('.rm-knowledge');
  const info=side.querySelector('[data-knowledge]'), back=side.querySelector('[data-connections]');
  const pairs=side.querySelector('[data-combinations]');
  const visual=side.querySelector('[data-visual]');
  const buttons=[info,back,pairs,visual];
  let pending;
  async function read(button,index=false) {
    const request=new AbortController();
    pending=request;
    const active=AbortSignal.any([signal,request.signal]);
    panel.scrollTop=0;
    panel.textContent=button===visual ? L('그림의 색과 빛을 읽고 있어요…','Reading color and light…') :
      button===pairs ? L('다른 그림의 LoRA 조합을 확인하고 있어요…','Comparing LoRAs in other images…') :
      L('보유한 모델과 대조하고 있어요…','Checking your model library…');
    try {
      if (index) {
        panel.textContent=L('이 기기에서 그림을 분석하고 있어요…','Analyzing this picture locally…');
        const response=await fetch('/api/reminique/asset-knowledge',{method:'POST',signal:active,cache:'no-store',
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({action:'index',asset:id})});
        if (!response.ok || (await response.json()).skipped) {
          panel.innerHTML=`<p>${L('그림을 분석하지 못했어요. 자산 지식에서 검색 상태를 확인해 주세요.','Analysis unavailable. Check the local search status.')}</p>
            <button type="button" data-open-assets>${L('자산 지식 열기','Open asset knowledge')}</button>`;
          return;
        }
      }
      const path=button===visual ? '/api/reminique/picture-visual' :
        button===pairs ? '/api/reminique/picture-combinations' : '/api/reminique/picture-knowledge';
      const response=await fetch(path,{method:'POST',signal:active,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({asset:id})});
      if (!response.ok) throw new Error();
      const data=await response.json();
      if (active.aborted) return;
      if (button===visual) renderVisual(panel,data,{id,signal:active,esc,L});
      else if (button===pairs) {
        renderCombinations(panel,data,esc,L);
        renderNearby(panel,data.nearby,esc,L,!!data.drafts?.example);
        mountDraftButtons(panel,data,{id,signal:active,L});
        panel.querySelector('[data-index-pair]')?.addEventListener('click',()=>read(button,true));
      } else render(panel,data,esc,L,id,active);
    } catch {
      if (!active.aborted) {
        panel.innerHTML=`<p>${L('지금은 이 그림을 확인할 수 없어요.','Could not check this picture right now.')}</p>
          <button type="button">${L('다시 확인','Try again')}</button>`;
        panel.querySelector('button').addEventListener('click',()=>read(button));
      }
    }
  }
  function show(button) {
    pending?.abort();
    onTab?.(button===pairs?'pairs':button===info?'info':'');
    links.hidden=button!==back;
    panel.hidden=button===back;
    stage.classList.toggle('rm-reading',button!==back);
    for (const item of buttons) item.setAttribute('aria-pressed',String(item===button));
    if (button!==back) void read(button);
  }
  for (const button of buttons) button.addEventListener('click',()=>show(button));
  show(tab==='pairs'?pairs:tab==='info'?info:linked?back:info);
}
