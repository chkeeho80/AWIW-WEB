import { FAMILY_DESCRIPTIONS } from '../shared/model-families.js';
import { visualRecipe, reuseLabel, incompatible } from './reminique-visual-recipe.js';
import { exampleNote } from './reminique-examples.js';
import { openRecommendedPair } from './reminique-pair-draft.js';
import { chooseOnePicture, pictureChoiceNote } from './reminique-one-picture.js';

export function scenePairings({root,signal,thumbnail,esc,L,run,message}) {
  const grid=root.querySelector('.rma-grid');
  const input=root.querySelector('input');
  const request=async(text,token)=>{
    const response=await fetch('/api/reminique/intent-pairs',{method:'POST',signal,cache:'no-store',
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({text,token})});
    if (!response.ok) throw Error(String(response.status));
    return response.json();
  };
  const paused=L('기억을 참조하지 않는 요청이거나 조합 추천이 꺼져 있어요.','Memory was excluded or pairings are paused.');
  const changed=L('추천 근거나 실행 환경이 바뀌었어요. 다시 추천받아 주세요.','The evidence or environment changed. Ask for pairings again.');
  const problems={
    paused,changed,settings:incompatible(L),
    environment:L('이미지 만들기에 사용할 Comfy 환경을 먼저 실행해 주세요.','Start your Comfy environment for Image Composer first.'),
    catalog:L('이 환경에서 해당 모델의 생성 설정을 사용할 수 없어요.','The image recipe is unavailable in this environment.'),
    paths:L('이 기기의 모델 폴더를 확인할 수 없어요.','Could not verify the local model folders.'),
    components:L('필요한 보조 모델을 확인할 수 없어요.','Could not verify the required supporting models.'),
    base:L('현재 환경에서 같은 기본 모델을 확인할 수 없어요.','Could not verify the exact base model.'),
    lora:L('현재 환경에서 같은 LoRA를 확인할 수 없어요.','Could not verify the exact LoRA.'),
  };
  function row(item,index) {
    const {count,selected,references,examples}=item;
    const notes=[pictureChoiceNote(item,L)].filter(Boolean);
    if (examples.length) notes.push(L('장면과 가까운 그림 '+examples.length+'장',examples.length+' visual matches'));
    if (count) notes.push(L('함께 쓴 작품 '+count+'개',count+(count===1?' work':' works')+' with both files'));
    else {
      if (item.baseCount) notes.push(L('기본 모델을 쓴 작품 '+item.baseCount+'개','Base used in '+item.baseCount+(item.baseCount===1?' work':' works')));
      notes.push(L('같은 계열 · 함께 쓴 기록 미확인','Same family · No confirmed use together'));
    }
    if (selected) notes.push(L('직접 고른 작품 '+selected+'개',selected+' picked or favorited'));
    if (references) notes.push(L('참조한 작품 '+references+'개',references+' used as references'));
    return `<article>
      <div class="rma-reason"><b>${esc(FAMILY_DESCRIPTIONS[item.family]||item.family)}</b>
        ${item.terms.length ? '<span>'+L('일치한 표현','Matched')+' · '+item.terms.map(esc).join(' / ')+'</span>' : ''}</div>
      <dl><dt>${L('기본 모델','Base')}</dt><dd>${esc(item.base)}</dd><dt>LoRA</dt><dd>${esc(item.file)}</dd></dl>
      <div class="rma-proof">${examples.map((id,i)=>`<button type="button" data-pair-example="${esc(id)}" aria-label="${L('근거 그림 보기','View matching picture')} ${i+1}"><img src="${thumbnail(id)}" alt=""></button>`).join('')}
        <p>${notes.join(' · ')}</p></div>
      ${visualRecipe(item.example,!!item.example?.token,esc,L)}
      ${item.external?`<p>${esc(exampleNote(item.external,L))}</p>`:''}
      <button type="button" data-scene-draft="${index}">${L('설명과 조합으로 새 작업 열기','Open draft with description and pairing')} ↗</button>
    </article>`;
  }
  return async text=>{
    grid.replaceChildren();
    message(L('장면과 어울리는 보유 모델과 LoRA를 찾고 있어요…','Checking your models and LoRAs for this scene…'));
    const data=await request(text);
    if (signal.aborted) return;
    if (data.status==='paused') return message(paused);
    if (!data.items?.length) return message(L('근거가 충분한 조합이 없어요. 화풍이나 조명을 더 적어 보세요.','No supported pairing yet. Try describing a style or lighting.'));
    const source=data.vision==='searched' ? L('파일 정보 · 사용 기록 · 그림 비교','File details · Usage · Visual search') :
      data.vision==='unavailable' ? L('파일 정보 · 사용 기록으로 추천했어요. 그림 비교는 사용할 수 없어요.','File details and usage only. Visual search is unavailable.') :
        L('보유 파일 정보와 사용 기록을 비교했어요.','Checked your file details and usage.');
    message(source+(data.partial ? L(' 일부 기록만 확인했어요.',' Partial history.') : ''));
    grid.innerHTML=`<section class="rma-suggestions">
      <button type="button" class="rm-one-choose" data-scene-choose>✦ ${L('레미니크에 한 장 맡기기','Let Reminique pick for one image')} <span>›</span></button>
      ${data.items.map(row).join('')}</section>`;
    for (const [index,article] of grid.querySelectorAll('article').entries()) {
      const controls=article.querySelector('[data-example-controls]');
      if (!controls) continue;
      const button=root.ownerDocument.createElement('button');
      button.type='button';
      button.dataset.sceneDraft=String(index);
      button.textContent=reuseLabel(L)+' ↗';
      controls.append(button);
    }
    const choose=grid.querySelector('[data-scene-choose]');
    choose.addEventListener('click',()=>void run(async()=>{
      const valid=()=>input.value.trim()===text && grid.contains(choose);
      message(L('실행할 수 있는 조합을 고르고 있어요…','Checking compatible pairings…'));
      const result=await chooseOnePicture({doc:root.ownerDocument,items:data.items,text,prompt:text,
        signal,L,esc,valid,request,manual:true});
      if (signal.aborted || !valid()) return;
      if (result.status==='canceled') return message(source);
      if (result.status!=='ready') return message(problems[result.status]||L('지금 실행할 수 있는 조합이 없어요.','No compatible pairing is available right now.'));
      const opened=await openRecommendedPair({...result,changedMessage:changed,signal});
      if (opened) root.closest('dialog')?.close();
      else message(L('이미지 만들기에서 진행 중인 작업을 먼저 확인해 주세요.','Check the current image task first.'));
    }));
    for (const button of grid.querySelectorAll('[data-scene-draft]')) {
      const item=data.items[Number(button.dataset.sceneDraft)];
      button.addEventListener('click',()=>void run(async()=>{
        if (input.value.trim()!==text) return message(changed);
        message(L('실제 모델 파일과 실행 환경을 확인하고 있어요…','Verifying files and environment…'));
        const token=button.closest('[data-example-controls]')?item.example?.token:item.token;
        if (!token) return message(changed);
        const result=await request(text,token);
        if (signal.aborted || input.value.trim()!==text || !grid.contains(button)) return;
        if (result.status!=='ready') {
          if (['changed','paused'].includes(result.status)) grid.replaceChildren();
          return message(problems[result.status]||changed);
        }
        const title=L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120);
        const opened=await openRecommendedPair({settings:{...result.settings,prompt:text},environment:result.environment,
          title,changedMessage:changed,signal});
        if (opened) root.closest('dialog')?.close();
        else message(L('이미지 만들기의 진행 중인 작업을 확인해 주세요.','Check the current image task and try again.'));
      }));
    }
  };
}
