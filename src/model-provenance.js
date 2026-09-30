import {getLocale} from './i18n.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const providerName={civitai:'Civitai',huggingface:'Hugging Face',civarchive:'CivArchive'};
const safeUrl=value=>{try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return'';}};

export function createModelProvenance({getItem,onChange=()=>{},onApplied=()=>{},openModel=()=>{},toast=()=>{},request}={}){
 const tr=(en,ko)=>getLocale()==='ko'?ko:en,cache=new Map(),pending=new Map();let activeId='',busy=false,error='',confirmRemove='',dialog=null,opener=null,generation=0;
 const api=request||(async(path,method='GET',body)=>{const response=await fetch(path,{method,cache:'no-store',headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||tr('Unable to load sources.','출처를 불러올 수 없습니다.'));return data;});
 const base=id=>'/api/asset-provenance/models/'+encodeURIComponent(id);
 const button=(label,action,id='',extra='')=>`<button type="button" class="button small-button" data-provenance-action="${action}" data-source-id="${escape(id)}" ${busy?'disabled':''} ${extra}>${label}</button>`;
 const external=(url,label)=>safeUrl(url)?`<a class="button small-button" href="${escape(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`:'';
 const stateLabel=status=>({available:tr('Available','이용 가능'),linked:tr('Reference link','참고 링크'),'not-found':tr('Not found at source','출처에서 찾지 못함'),'auth-required':tr('Sign-in required','인증 필요'),error:tr('Check failed','확인 실패'),unavailable:tr('Currently unavailable','현재 연결 불가')})[status]||tr('Not checked','미확인');
 const date=value=>{if(!value)return tr('Not checked','미확인');const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString(getLocale()==='ko'?'ko-KR':'en-US'):'—';};
 function render(item){
  if(!item||item.remoteOnly)return'';
  const data=cache.get(item.id),asset=data?.asset||{},sources=data?.sources||[],loading=pending.has(item.id),current=activeId===item.id;
  return `<section class="model-source-panel" aria-label="${tr('Model sources','모델 출처')}" aria-busy="${busy||loading}"><header><div><h3>${tr('Sources for this file','이 파일의 출처')}</h3><p>${tr('Keep source metadata together and choose which source represents this asset.','출처별 정보를 함께 보관하고 자산을 대표할 출처를 선택합니다.')}</p></div><div>${button(tr('Add source','출처 추가'),'add')}${button(loading?tr('Loading…','불러오는 중…'):tr('Refresh sources','출처 새로고침'),'sync','',loading?'disabled':'')}</div></header>
   ${current&&error?`<p class="model-notice error" role="alert">${escape(error)}</p>`:''}
   ${loading&&!data?`<p role="status">${tr('Loading saved sources…','저장된 출처 불러오는 중…')}</p>`:''}
   ${data&&asset.hashRequired?`<p class="model-provenance-note">${tr('Refresh sources to compute this file’s SHA-256 and check its identity.','출처를 새로고침하면 이 파일의 SHA-256을 계산하고 동일한 파일인지 확인합니다.')}</p>`:''}
   <div class="model-provenance-list">${sources.map(source=>sourceCard(source,asset.primarySourceId,asset.primarySelection)).join('')}</div>
   ${data?.relatedReferences?.length?`<section class="model-provenance-related"><h4>${tr('Related pages · different files','관련 페이지 · 다른 파일')}</h4><p class="model-provenance-note">${tr('These pages have a different SHA-256. Their names, descriptions and previews are not applied to this asset.','이 페이지의 파일은 SHA-256이 다릅니다. 이름·설명·썸네일을 현재 자산에 적용하지 않습니다.')}</p>${data.relatedReferences.map(reference=>referenceCard(reference,asset.sha256)).join('')}</section>`:''}
   ${data&&!sources.length?`<p class="model-provenance-empty">${tr('Refresh sources to match this file with Civitai, then archived metadata and verified mirrors when needed.','출처를 새로고침하면 Civitai를 확인하고, 필요하면 보관된 메타데이터와 동일 파일의 미러도 찾아 연결합니다.')}</p>`:''}
   ${data?.archiveLookupUrl?`<div class="model-provenance-archive">${external(data.archiveLookupUrl,tr('View archive lookup','아카이브 조회 보기'))}<small>${tr('Source refresh checks exact file hashes. Archived metadata and download mirrors keep their own source labels.','출처 새로고침은 파일 해시를 대조합니다. 과거 메타데이터와 다운로드 미러는 각각의 출처를 표시합니다.')}</small></div>`:''}
   ${asset.localInstances?.length>1?`<section class="model-provenance-copies"><h4>${tr('Identical local files','동일한 로컬 파일')} <span>${asset.localInstances.length}</span></h4><p>${tr('These files have the same full SHA-256. Each location is still managed separately.','전체 SHA-256이 같은 파일입니다. 각 저장 위치의 파일은 개별적으로 관리합니다.')}</p><ul>${asset.localInstances.map(copy=>`<li><div><strong>${escape(copy.file)}</strong><small>${escape(copy.path)}</small></div>${copy.id===item.id?`<span class="model-provenance-badge">${tr('This file','현재 파일')}</span>`:button(tr('Open','열기'),'open-copy',copy.id)}</li>`).join('')}</ul></section>`:''}
   ${asset.sha256?`<details class="model-provenance-hash"><summary>SHA-256</summary><code>${escape(asset.sha256)}</code></details>`:''}</section>`;
 }
 function sourceCard(source,primaryId,selection='manual'){
  const primary=source.id===primaryId,manual=selection==='manual',metadata=source.metadata||{},name=providerName[source.provider]||source.provider;
  const verified=source.verified===true&&/^[a-f\d]{64}$/i.test(source.sha256||'');
  const status=stateLabel(source.status),identity=verified?tr('SHA-256 match','SHA-256 일치'):tr('Identity not verified','동일 파일 미확인');
  return `<article class="model-provenance-card ${primary?'is-primary':''}"><div class="model-provenance-card-head"><strong>${escape(name)}</strong><div>${primary?`<span class="model-provenance-badge primary">${manual?tr('Primary','대표 출처'):tr('Primary · Auto','대표 · 자동')}</span>`:''}<span class="model-provenance-badge ${verified?'verified':''}">${identity}</span></div></div>
    <h4>${escape(metadata.name||metadata.modelName||source.label||name)}</h4>${metadata.version||metadata.creator||metadata.baseModel?`<p class="model-provenance-summary">${[metadata.version,metadata.creator,metadata.baseModel].filter(Boolean).map(escape).join(' · ')}</p>`:''}
    ${source.official?`<p class="model-provenance-official">${source.officialBasis==='user-declared'?tr('Author’s distribution page · designated by you','제작자 배포처 · 사용자 지정'):tr('Author’s distribution page','제작자 배포처')}</p>`:''}
    ${source.provider==='civarchive'&&verified?`<p class="model-provenance-note">${tr('This archived listing includes a file with your exact SHA-256. Its description and images belong to the shared model/version page, which can change after that file was uploaded.','이 보관 목록에 현재 파일과 SHA-256이 같은 파일이 있습니다. 설명과 이미지는 모델·버전 공통 페이지 정보이므로, 해당 파일 업로드 이후에 변경되었을 수 있습니다.')}</p>`:''}
    ${source.currentFileMismatch?`<p class="model-provenance-note">${tr('The current Civitai download has a different SHA-256. It is listed separately as a related file; its metadata is not imported.','현재 Civitai 다운로드의 SHA-256은 다릅니다. 별도의 관련 파일로 표시하며, 그 파일의 메타데이터는 가져오지 않습니다.')}</p>`:''}
    ${source.role==='mirror'?`<p class="model-provenance-note">${tr('Verified file mirror · not designated as the original publisher','동일 파일 미러 · 원래 제작자의 배포처로 지정되지 않음')}</p>`:''}
    <p class="model-provenance-state"><span>${escape(status)}</span><small>${tr('Checked','확인')} ${escape(date(source.lastChecked))}</small></p>
    ${source.error?`<p class="model-provenance-note">${escape(source.error)} ${verified?tr('The saved match and metadata are kept.','저장된 일치 정보와 메타데이터는 유지합니다.'):''}</p>`:''}
    <div class="model-provenance-actions">${external(source.url,tr('Visit source','출처 방문'))}${source.provider==='civarchive'?external(source.originalUrl,tr('Original Civitai page','원래 Civitai 페이지')):''}${button(tr('Check again','다시 확인'),'sync',source.id)}${!primary&&source.primaryEligible?button(tr('Use as primary','대표 출처로 사용'),'primary',source.id):''}${primary&&manual?button(tr('Use automatic choice','자동 선택으로'),'automatic'):''}${source.provider!=='civitai'?button(tr('Remove link','연결 해제'),'remove',source.id):''}</div>
    ${verified?`<details class="model-provenance-evidence"><summary>${tr('File match evidence','동일 파일 확인 근거')}</summary><dl><dt>${tr('Matched file','일치한 파일')}</dt><dd>${escape(metadata.file||metadata.files?.[0]?.name||source.evidence?.fileName||'—')}${metadata.fileId?` · #${escape(metadata.fileId)}`:''}</dd><dt>SHA-256</dt><dd><code>${escape(source.sha256)}</code></dd>${source.provider==='civarchive'?`<dt>${tr('File record updated','파일 기록 갱신')}</dt><dd>${escape(date(source.archival?.fileUpdatedAt))}</dd><dt>${tr('Model page updated','모델 페이지 갱신')}</dt><dd>${escape(date(source.archival?.modelUpdatedAt))}</dd><dt>${tr('Version page updated','버전 페이지 갱신')}</dt><dd>${escape(date(source.archival?.versionUpdatedAt))}</dd>`:''}${metadata.commit?`<dt>${tr('Repository revision','저장소 리비전')}</dt><dd><code>${escape(metadata.commit)}</code></dd>`:''}</dl></details>`:''}
    ${confirmRemove===source.id?`<div class="model-provenance-confirm"><span>${tr('Remove this saved source link? The local model file stays in place.','저장된 출처 연결을 해제할까요? 로컬 모델 파일은 유지합니다.')}</span>${button(tr('Cancel','취소'),'cancel-remove')}${button(tr('Remove link','연결 해제'),'confirm-remove',source.id)}</div>`:''}
    ${metadata.description?`<details class="model-provenance-description"><summary>${tr('Saved source description','저장된 출처 설명')}</summary><p>${escape(metadata.description)}</p></details>`:''}
  </article>`;
 }
 function referenceCard(reference,localHash){
  return `<article class="model-provenance-reference"><div><strong>${escape(reference.name||reference.file||providerName[reference.provider]||reference.provider)}</strong><span class="model-provenance-badge">${tr('Different file · reference only','다른 파일 · 참고용')}</span></div><p class="model-provenance-summary">${[providerName[reference.provider]||reference.provider,reference.version,reference.file].filter(Boolean).map(escape).join(' · ')}</p><details class="model-provenance-evidence"><summary>${tr('Compare SHA-256','SHA-256 비교')} · ${escape(String(localHash||'').slice(0,12))}… ≠ ${escape(String(reference.sha256||'').slice(0,12))}…</summary><dl><dt>${tr('Your file','내 파일')}</dt><dd><code>${escape(localHash)}</code></dd><dt>${tr('Linked file','연결된 파일')}</dt><dd><code>${escape(reference.sha256)}</code>${reference.fileId?` · #${escape(reference.fileId)}`:''}</dd></dl></details><div class="model-provenance-actions">${external(reference.url,tr('View related page','관련 페이지 보기'))}</div></article>`;
 }
 async function load(item,{force=false}={}){
  if(!item?.id||item.remoteOnly)return;const id=item.id,token=generation;if(activeId!==id)error='';activeId=id;
  if(force&&pending.has(id))await pending.get(id);
  if(token!==generation)return;
  if(!force&&cache.has(id)||pending.has(id))return pending.get(id);
  const job=(async()=>{try{const data=await api(base(id));if(token!==generation)return;cache.set(id,data);if(activeId===id)error='';}catch(e){if(token===generation&&activeId===id)error=e.message;}finally{if(token===generation){pending.delete(id);if(getItem()?.id===id)onChange();}}})();
  pending.set(id,job);onChange();return job;
 }
 async function mutate(action,sourceId='',body){
  const item=getItem();if(!item||item.remoteOnly||busy)return;const id=item.id,token=generation;activeId=id;busy=true;error='';onChange();
  try{await api(base(id)+(action==='link'?'/sources':action==='remove'?'/sources/'+encodeURIComponent(sourceId):action==='primary'||action==='automatic'?'/primary':'/sync'),action==='remove'?'DELETE':'POST',action==='remove'?undefined:action==='link'?body:action==='primary'?{sourceId}:action==='automatic'?{sourceId:null}:sourceId?{sourceId}:{});if(token!==generation)return;await load(item,{force:true});if(token!==generation)return;if(getItem()?.id===id)await onApplied(id);if(token===generation){confirmRemove='';toast(tr('Sources updated.','출처를 업데이트했습니다.'));}}
  catch(e){if(token===generation)error=e.message;throw e;}
  finally{if(token===generation){busy=false;onChange();}}
 }
 async function action(name,sourceId=''){
  if(busy)return;if(name==='add'){openLink();return;}if(name==='open-copy'){openModel(sourceId);return;}
  if(name==='remove'){confirmRemove=sourceId;onChange();return;}if(name==='cancel-remove'){confirmRemove='';onChange();return;}
  if(name==='reload'){await load(getItem(),{force:true});return;}
  if(['sync','primary','automatic','confirm-remove'].includes(name))try{await mutate(name==='confirm-remove'?'remove':name,sourceId);}catch{}
 }
 function openLink(){
  closeLink();opener=document.activeElement;dialog=document.createElement('dialog');dialog.className='asset-delete-dialog model-source-link-dialog';dialog.setAttribute('aria-labelledby','model-source-link-title');
  dialog.innerHTML=`<form><header><h2 id="model-source-link-title">${tr('Add a model source','모델 출처 추가')}</h2>${button(tr('Cancel','취소'),'close-link')}</header><div class="asset-operation-body"><p>${tr('Paste a Civitai, Hugging Face or CivArchive model page.','Civitai, Hugging Face 또는 CivArchive 모델 페이지 주소를 붙여넣으세요.')}</p><label>${tr('Source URL','출처 주소')}<input type="url" name="url" required placeholder="https://huggingface.co/creator/model" autocomplete="off"></label><label class="model-source-official"><input type="checkbox" name="official"><span>${tr('I recognize this as the author’s distribution page','이 주소가 제작자의 배포처임을 확인했습니다')}<small>${tr('Recorded as your designation. Matching files alone do not prove the publisher’s identity.','사용자 지정 정보로 기록합니다. 파일이 같다는 것만으로 게시자가 제작자임을 증명하지는 않습니다.')}</small></span></label><p class="model-source-link-error" role="alert"></p></div><footer><button type="submit" class="button primary">${tr('Check and add source','확인 후 출처 추가')}</button></footer></form>`;
  document.body.append(dialog);dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)closeLink();});dialog.addEventListener('click',event=>{if(event.target.closest('[data-provenance-action="close-link"]')&&!busy)closeLink();});
  dialog.querySelector('form').addEventListener('submit',async event=>{event.preventDefault();if(busy)return;const currentDialog=dialog,token=generation,form=event.currentTarget,submit=form.querySelector('[type="submit"]'),message=form.querySelector('[role="alert"]'),url=form.elements.url.value.trim(),official=form.elements.official.checked;for(const input of form.querySelectorAll('input,button'))input.disabled=true;message.textContent=tr('Checking the source…','출처 확인 중…');try{await mutate('link','',{url,official});if(dialog===currentDialog&&token===generation)closeLink();}catch(e){if(dialog===currentDialog&&token===generation){message.textContent=e.message;for(const input of form.querySelectorAll('input,button'))input.disabled=false;}}});
  dialog.showModal();dialog.querySelector('input[name="url"]').focus();
 }
 function closeLink(){if(dialog){dialog.close();dialog.remove();dialog=null;}opener?.isConnected&&opener.focus?.({preventScroll:true});opener=null;}
 function mount(root,signal){root.addEventListener('click',event=>{const target=event.target.closest?.('[data-provenance-action]');if(target&&!target.disabled)void action(target.dataset.provenanceAction,target.dataset.sourceId);},{signal});}
 function dispose(){generation++;pending.clear();cache.clear();closeLink();busy=false;activeId='';error='';confirmRemove='';}
 return {render,load,mount,dispose};
}
