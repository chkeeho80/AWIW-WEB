import {getLocale} from './i18n.js';
import {REFERENCE_PROMPT_LIMIT,normalizePromptReference,combineReferenceSources,referenceSourcePrompt} from './prompt-reference-core.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tr=(en,ko)=>getLocale()==='ko'?ko:en;
async function request(route,body){const r=await fetch('/api/prompts/references/'+route,{method:body===undefined?'GET':'POST',...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)})});const data=await r.json();if(!r.ok)throw Error(data.error?.message||r.statusText);return data;}
export async function prepareReferenceFile(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>40*1024*1024)throw Error(tr('Use PNG, JPEG or WebP images under 40 MiB.','40MiB 이하의 PNG, JPEG, WebP 이미지를 선택하세요.'));
  const image=await createImageBitmap(file);try{const ratio=Math.min(1,1024/Math.max(image.width,image.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);return{name:file.name,data:canvas.toDataURL('image/jpeg',.9)};}finally{image.close();}
}
export async function prepareReferenceAsset(asset,{fetcher=fetch,prepareFile=prepareReferenceFile,signal}={}){
  if(typeof asset?.assetId!=='string'||!asset.assetId||asset.assetId.length>200||asset.assetId.includes('\0'))throw Error(tr('Choose a registered image.','등록된 이미지를 선택하세요.'));
  const response=await fetcher('/api/gallery/images/'+encodeURIComponent(asset.assetId)+'/file',{signal});
  if(!response.ok){const data=await response.json().catch(()=>null);throw Error(data?.error?.message||tr('The original image could not be opened. Rescan its folder and try again.','원본 이미지를 열지 못했습니다. 폴더를 다시 스캔한 뒤 시도하세요.'));}
  if(Number(response.headers.get('Content-Length'))>40*1024*1024)throw Error(tr('Use PNG, JPEG or WebP images under 40 MiB.','40MiB 이하의 PNG, JPEG, WebP 이미지를 선택하세요.'));
  const blob=await response.blob();signal?.throwIfAborted();
  return prepareFile(new File([blob],String(asset.name||'image').slice(0,255),{type:blob.type}));
}
export function createPromptReferences({getReference,applyReference,toast=()=>{},api=request,prepareFile=prepareReferenceFile,prepareAsset=prepareReferenceAsset,pollMs=1200}={}){
  let dialog=null,state=null,reference=null,originalPrompt='',originalAnalyzed=false,uploads=[],job=null,error='',busy=false,timer=null,epoch=0,opener=null,assetRequest=null,assetSource=null,analysisSource=null,assetMode=false;
  const button=(action,text,disabled=false,primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-ref-action="${action}"${disabled?' disabled':''}>${esc(text)}</button>`;
  const running=()=>job?.status==='running';
  const foreignAnalysis=()=>Boolean(state?.active&&state.active.id!==job?.id);
  const locked=()=>busy||running()||foreignAnalysis()||state?.runtime?.preparation?.status==='running';
  const validPrompt=()=>Boolean(reference?.prompt?.trim())&&reference.prompt.length<=REFERENCE_PROMPT_LIMIT;
  function sourceReference(value){
    const normalized=normalizePromptReference(value);
    if(!normalized||normalized.mode==='source')return normalized;
    const prompt=referenceSourcePrompt(normalized);
    return {...combineReferenceSources(normalized.sources,prompt||'Pending source'),prompt};
  }
  function analyzedReference(value){
    if(value.mode==='source'&&!value.prompt?.trim()){
      // Keep failed synthesis separate from the per-image descriptions. An
      // editable empty source is not a completed combined analysis.
      const normalized=normalizePromptReference({mode:'source',prompt:'Pending source',sources:value.sources});
      return {...normalized,prompt:''};
    }
    return combineReferenceSources(value.sources,value.prompt);
  }
  function useAnalysis(value){
    if(!value?.sources?.length)return;
    reference=analyzedReference(value);originalPrompt=reference.prompt;originalAnalyzed=Boolean(originalPrompt);
  }
  function rememberOriginal(value){
    if(!reference||!value?.sources?.length||JSON.stringify(reference.sources.map(s=>s.id))!==JSON.stringify(value.sources.map(s=>s.id)))return;
    const original=analyzedReference(value).prompt;
    if(original){originalPrompt=original;originalAnalyzed=true;}
  }
  function syncPromptControls(){
    const apply=dialog?.querySelector('[data-ref-action="apply"]'),reset=dialog?.querySelector('[data-ref-action="reset-prompt"]');
    if(apply)apply.disabled=locked()||!validPrompt();
    if(reset)reset.disabled=locked()||reference?.prompt===originalPrompt;
  }
  function render(){
    if(!dialog)return;
    const preparing=state?.runtime?.preparation?.status==='running',progress=state?.runtime?.preparation,isLocked=locked();
    const editor=dialog.querySelector('[data-ref-prompt]'),focused=editor===document.activeElement,selection=focused?[editor.selectionStart,editor.selectionEnd]:null;
    const reviewing=dialog.querySelector('[data-ref-source-details]')?.open;
    const phase=running()?(job.phase==='synthesizing'?tr('Combining image descriptions','이미지 분석을 하나의 소스로 구성 중'):tr('Analyzing','분석 중')):job?.status==='complete'?tr('Analysis complete','분석 완료'):job?.status==='partial'?tr('Partial analysis — review the available descriptions.','일부 분석 완료 — 사용 가능한 설명을 확인하세요.'):job?.status==='canceled'?tr('Analysis stopped','분석 중단'):tr('Analysis failed','분석 실패');
    dialog.innerHTML=`<header><div><h2 id="prompt-reference-title">${tr('Reference images','레퍼런스 이미지')}</h2><p>${tr('Analyze images on this PC and open the complete prompt as your source.','이 PC에서 이미지를 분석하고 전체 프롬프트를 기본 소스로 여세요.')}</p></div>${button('close',tr('Close','닫기'))}</header>
      <div class="prompt-reference-body"><section class="prompt-reference-input">
        <div class="prompt-reference-upload"><label class="button">${tr('Add images','이미지 추가')}<input type="file" accept="image/png,image/jpeg,image/webp" multiple data-ref-files ${isLocked?'disabled':''}></label><span>${tr('1–6 images · processed on this PC','이미지 1~6장 · 이 PC에서 분석')}</span></div>
        <div class="prompt-reference-thumbs">${uploads.length?uploads.map((file,i)=>`<figure><img src="${esc(file.data)}" alt="${esc(file.name)}"><figcaption>${esc(file.name)}</figcaption>${button('remove-'+i,'×',isLocked).replace('<button ',`<button aria-label="${esc(tr('Remove image: ','이미지 제거: ')+file.name)}" `)}</figure>`).join(''):(reference?.sources||[]).map(s=>`<figure><img src="/api/prompts/references/images/${esc(s.id)}" alt="${esc(s.name)}"><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div>
        <div class="prompt-reference-actions">${state&&!state.ready?button('prepare',preparing?tr('Preparing image analysis…','이미지 분석 준비 중…'):tr('Prepare image analysis','이미지 분석 준비'),isLocked,true):button('analyze',tr('Analyze images','이미지 분석'),isLocked||!uploads.length||!state?.ready,true)}${!job&&state?.latest?.sources?.length?button('restore',tr('Restore last analysis','마지막 분석 불러오기'),isLocked):''}${running()?button('cancel',tr('Stop analysis','분석 중단'),busy):''}${preparing?button('cancel-prepare',tr('Cancel download','다운로드 취소'),busy):''}</div>
        ${state&&!state.ready?`<p class="small muted">${tr('Image analysis uses Gemma locally. The vision component is downloaded once (about 534 MiB); missing model weights are also prepared.','이미지 분석은 로컬 Gemma를 사용합니다. 이미지 인식 부품(약 534MiB)을 한 번 내려받고, 모델이 없으면 함께 준비합니다.')}</p>`:''}
        ${preparing?`<progress max="${progress.totalBytes||1}" value="${progress.downloadedBytes||0}"></progress><p class="small muted">${esc(progress.current||'')} · ${Math.round((progress.downloadedBytes||0)/1048576)} MiB</p>`:''}
        ${job?`<p role="status">${phase} · ${Number(job.completed)||0}/${Number(job.total)||0}</p>${(job.failures||[]).map(f=>`<p class="p-ai-error">${esc(f.name)}: ${esc(f.error)}</p>`).join('')}`:''}
        ${foreignAnalysis()?`<p role="status">${tr('Another image analysis is running. Your selected image stays here until it finishes.','다른 이미지 분석이 진행 중입니다. 완료될 때까지 선택한 이미지를 이 창에 유지합니다.')}</p>`:''}
      </section>
      ${reference?`<section class="prompt-reference-source"><div class="prompt-reference-source-heading"><label for="reference-source-prompt">${tr('Source prompt','기본 소스 프롬프트')}</label>${button('reset-prompt',originalAnalyzed?tr('Restore analyzed prompt','분석 원문 복원'):tr('Reset edits','수정 되돌리기'),isLocked||reference.prompt===originalPrompt)}</div>
        <p id="reference-source-help" class="small muted">${tr('Edit the complete description, then use it as the draft. Selected materials or a random combination remix this entire source into a separate result.','전체 설명을 편집한 뒤 초안으로 사용하세요. 선택한 재료나 랜덤 조합은 이 소스 전체를 다시 구성해 별도의 결과를 만듭니다.')}</p>
        <textarea id="reference-source-prompt" data-ref-prompt rows="14" maxlength="${REFERENCE_PROMPT_LIMIT}" aria-describedby="reference-source-help" spellcheck="false" ${isLocked?'disabled':''}>${esc(reference.prompt)}</textarea>
        ${uploads.length&&!job?`<p class="small muted">${tr('The new images are ready to analyze. The source above is from the previous analysis.','새 이미지를 분석할 준비가 되었습니다. 위 소스는 이전 분석 결과입니다.')}</p>`:''}
        <details class="prompt-reference-originals" data-ref-source-details ${reviewing||!reference.prompt?'open':''}><summary>${tr('Review image descriptions','이미지별 분석 보기')} · ${reference.sources.length}</summary>${reference.sources.map(s=>`<article><h3>${esc(s.name)}</h3><p>${esc(s.prompt)}</p></article>`).join('')}</details>
      </section>`:`<section class="prompt-reference-empty"><h3>${tr('Start with an image','이미지에서 시작하기')}</h3><p class="muted">${tr('The full analyzed prompt appears here. You can edit it before opening it as your source.','분석한 전체 프롬프트가 여기에 표시됩니다. 기본 소스로 열기 전에 직접 편집할 수 있습니다.')}</p></section>`}
      <p class="p-ai-error" role="alert"${error?'':' hidden'}>${esc(error)}</p></div>
      <footer><span>${tr('The source stays editable. Materials and random combinations transform the whole prompt, while the result stays separate.','소스는 계속 편집할 수 있습니다. 재료와 랜덤 조합은 전체 프롬프트를 바꾸며 결과는 별도로 유지됩니다.')}</span>${reference&&!assetMode?button('clear',tr('Detach image references','이미지 출처 연결 해제'),isLocked).replace('<button ',`<button title="${esc(tr('Keep the draft text and detach its image references.','초안 본문을 유지하고 이미지 출처 연결만 해제합니다.'))}" `):''}${button('apply',tr('Use as source','기본 소스로 사용'),isLocked||!validPrompt(),true)}</footer>`;
    if(focused){const next=dialog.querySelector('[data-ref-prompt]');next?.focus();if(selection)next?.setSelectionRange(...selection);}
  }
  function schedule(){clearTimeout(timer);if(dialog&&(running()||foreignAnalysis()||state?.runtime?.preparation?.status==='running'))timer=setTimeout(()=>void poll(),pollMs);}
  async function poll(){const token=epoch;try{const next=await api('status');if(token!==epoch)return;state=next;if(job&&running()){const result=await api('jobs/'+job.id);if(token!==epoch)return;job=result;if(!running())useAnalysis(job);if(job.error)error=job.error;}render();}catch(e){if(token===epoch){error=e.message;render();}}finally{if(token===epoch)schedule();}}
  async function act(action){
    if(action==='close'){close();return;}if(busy||action==='clear'&&assetMode)return;
    if(locked()&&!['cancel','cancel-prepare'].includes(action))return;
    const token=epoch;error='';
    if(action.startsWith('remove-')){uploads.splice(Number(action.slice(7)),1);assetSource=null;render();return;}
    if(action==='reset-prompt'){if(reference)reference.prompt=originalPrompt;render();return;}
    if(action==='apply'&&!validPrompt())return;
    busy=true;render();try{
      if(action==='prepare'){await api('prepare',{});const next=await api('status');if(token===epoch)state=next;}
      if(action==='cancel-prepare'){await api('cancel-prepare',{});const next=await api('status');if(token===epoch)state=next;}
      if(action==='analyze'){const source=assetSource;const next=await api('analyze',{images:uploads});if(token===epoch){job=next;analysisSource=source;reference=null;originalPrompt='';originalAnalyzed=false;if(!running())useAnalysis(job);if(job.error)error=job.error;}}
      if(action==='cancel'&&job){const next=await api('jobs/'+job.id+'/cancel',{});if(token===epoch){job=next;if(!running())useAnalysis(job);if(job.error)error=job.error;}}
      if(action==='restore'&&state?.latest?.sources?.length){job=state.latest;useAnalysis(job);uploads=[];assetSource=null;analysisSource=null;if(job.error)error=job.error;}
      if(action==='apply'){
        const applied=await applyReference(normalizePromptReference({...reference,mode:'source'}),{sourceReference:analysisSource});
        if(token!==epoch)return;
        if(applied===false){error=tr('The source could not be opened in a draft. Your edited source is kept here; close an unused draft if needed and try again.','초안에 기본 소스를 열지 못했습니다. 편집한 소스는 이 창에 유지됩니다. 필요하면 사용하지 않는 초안을 닫은 뒤 다시 시도하세요.');return;}
        toast(tr('Image analysis opened as the source draft.','이미지 분석을 기본 소스 초안으로 열었습니다.'));close();
      }
      if(action==='clear'){
        const applied=await applyReference(null);if(token!==epoch)return;
        if(applied===false){error=tr('Image references could not be detached. Your source is kept here.','이미지 출처 연결을 해제하지 못했습니다. 소스는 이 창에 유지됩니다.');return;}
        toast(tr('Image references detached. Draft text is kept.','이미지 출처 연결을 해제했습니다. 초안 본문은 유지됩니다.'));close();
      }
    }catch(e){if(token===epoch)error=e.message;}finally{if(token===epoch){busy=false;render();schedule();}}
  }
  function editPrompt(target){if(!locked()&&reference&&target.matches('[data-ref-prompt]')){reference.prompt=target.value;syncPromptControls();}}
  async function changed(event){if(locked())return;const target=event.target;editPrompt(target);
    if(target.matches('[data-ref-files]')){const selected=[...target.files];if(!selected.length)return;const token=epoch;busy=true;error='';render();try{if(uploads.length+selected.length>6)throw Error(tr('Choose at most six images.','이미지는 최대 6장까지 선택하세요.'));const added=[];for(const file of selected)added.push(await prepareFile(file));if(token===epoch){uploads.push(...added);job=null;assetSource=null;}}catch(e){if(token===epoch)error=e.message;}finally{if(token===epoch){busy=false;render();}}}
  }
  async function open({asset=null}={}){
    close();opener=document.activeElement;const token=epoch;uploads=[];job=null;state=null;error='';busy=Boolean(asset);assetMode=Boolean(asset);reference=null;originalPrompt='';originalAnalyzed=false;assetSource=null;analysisSource=null;
    if(!asset)try{reference=sourceReference(getReference?.());originalPrompt=reference?.prompt||'';}catch(e){error=e.message;}
    dialog=document.createElement('dialog');dialog.className='prompt-reference-dialog';dialog.setAttribute('aria-labelledby','prompt-reference-title');dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('click',e=>{const b=e.target.closest('[data-ref-action]');if(b)void act(b.dataset.refAction);});dialog.addEventListener('change',e=>void changed(e));dialog.addEventListener('input',e=>editPrompt(e.target));document.body.append(dialog);render();dialog.showModal();
    const loadAsset=async()=>{if(!asset)return;const request=new AbortController();assetRequest=request;const file=await prepareAsset(asset,{signal:request.signal});if(token===epoch){uploads=[file];assetSource={type:'gallery',id:asset.assetId};}};
    const readStatus=async()=>{const next=await api('status');if(token!==epoch)return;state=next;rememberOriginal(state.latest);if(state.active&&!asset)job=state.active;};
    const results=await Promise.allSettled([readStatus(),loadAsset()]);
    if(token===epoch){error=results.filter(result=>result.status==='rejected').map(result=>result.reason?.message||String(result.reason)).join('\n')||error;busy=false;assetRequest=null;render();schedule();}
  }
  function close(){epoch++;clearTimeout(timer);assetRequest?.abort();assetRequest=null;dialog?.close();dialog?.remove();dialog=null;opener?.isConnected&&opener.focus?.();opener=null;}
  return{open,close};
}
