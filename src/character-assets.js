import { t, getLocale } from './i18n.js';
import './locales/character-assets.js';
import './locales/character-studio.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { createProductionMediaPreview, productionPreviewMediaUrl } from './production-media-preview.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, APPEARANCE_GROUPS } from './character-studio-state.js';
import { createCharacterDeletionDialog } from './character-delete-dialog.js';

const coreRoles = CHARACTER_BASE_REFERENCE_ROLES;
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

export function characterAssetHistoryRows(rows=[],filter='all',approved=[]){
  const current=new Set(approved.map(row=>row.assetId));
  return rows.filter(row=>filter==='candidate'?(row.roles||[]).includes('candidate'):filter==='replaced'?!current.has(row.assetId)&&(row.roles||[]).some(role=>[...coreRoles,...CHARACTER_BODY_REFERENCE_ROLES].includes(role)):filter==='generated'?row.generated===true:filter==='existing'?row.generated===false||row.provenance==='inherited':true);
}

/** Media projections use Gallery details; restoration uses the existing Character owner. */
export function createCharacterAssets({icon=()=>'',escapeHtml=escapeText,fetcher=(...args)=>fetch(...args),openMedia}={}) {
  const h=escapeHtml, text=(key,values)=>t('characterAssets.'+key,values);
  const characterApi=createCharacterStudioApi({fetcher});
  const navigation=createAssetNavigationPanel({key:'character-references',externalResize:true});
  let root=null,win=null,events=null,timer=null,searchTimer=null,listRead=null,detailRead=null;
  let items=[],total=0,query='',characterId='',focusAssetId='',targetScrollPending=false,payload=null,history=[],historyTotal=0,listBusy=false,detailBusy=false,historyFilter='all',inspectorRead=null,inspectorBusy=false;
  let listEpoch=0,detailEpoch=0,listKey='',contentKey='',listError=false,detailError=false,view='active',restoring=false,restoreRequest=null,restoreError=false;
  const mediaById=new Map(),inspectorDetails=new Map();
  const preview=createProductionMediaPreview({getRoot:()=>root,labels:key=>text({preview:'preview',close:'close',error:'mediaError'}[key])});
  const permanentDeletion=createCharacterDeletionDialog({getRoot:()=>root,fetcher,escapeHtml:h,
    isCurrent:snapshot=>Boolean(root&&view==='trash'&&characterId===snapshot.id&&payload?.revision===snapshot.revision)});
  const el=selector=>root?.querySelector(selector);
  const roleText=role=>{if(role==='candidate')return t('characterStudio.candidate');const key='characterStudio.role_'+role,label=t(key);return label===key?text('source'):label;};
  const dateText=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleDateString(getLocale()==='ko'?'ko-KR':'en-US',{year:'numeric',month:'short',day:'numeric'}):'';};
  const button=(label,action,extra='')=>`<button type="button" class="button" data-ca-action="${action}" ${extra}>${h(label)}</button>`;
  const detailLink=(row,compact=false)=>safeId(row?.assetId)?`<a class="button ca-details${compact?' ca-media-icon':''}" href="#assets/images?asset=${encodeURIComponent(row.assetId)}" data-ca-details="${h(row.assetId)}" title="${h(text('detailsHelp'))}"${compact?` aria-label="${h(text('details'))}"`:''}>${icon('circle-info')}${compact?'':' '+h(text('details'))}</a>`:'';
  const previewButton=(row,compact=false)=>safeId(row?.assetId)?`<button type="button" class="button${compact?' ca-media-icon':''}" data-ca-preview="${h(row.assetId)}"${compact?` title="${h(text('preview'))}" aria-label="${h(text('preview'))}"`:''}>${compact?icon('scan'):h(text('preview'))}</button>`:'';
  function appearanceDetails(character) {
    const fields=APPEARANCE_GROUPS.flatMap(group=>group.fields),value=character.appearance||{};
    const rows=fields.flatMap(field=>{const selected=field.options.find(option=>option.value===value[field.key]);return selected?[{key:field.key,label:t(field.labelKey),value:t(selected.labelKey)}]:[];});
    if(!rows.length)return '';
    const summary=rows.filter(row=>['gender','age','heritage','height','bodyType','hairStyle','hairColor','outfit'].includes(row.key));
    const list=values=>values.map(row=>`<div><dt>${h(row.label)}</dt><dd>${h(row.value)}</dd></div>`).join('');
    return `<section class="ca-design"><h3>${h(text('savedDesign'))}</h3><p class="ca-appearance-summary">${summary.map(row=>h(row.value)).join(' · ')}</p><dl class="ca-design-summary">${list(summary)}</dl><details><summary>${h(text('allDesignDetails'))}</summary><p>${h(text('savedDesignHelp'))}</p><dl>${list(rows)}</dl></details></section>`;
  }
  function image(row,{large=false,alt=''}={}) {
    const url=productionPreviewMediaUrl(large?row?.mediaUrl||row?.thumbnailUrl:row?.thumbnailUrl||row?.mediaUrl);
    return url && row?.available!==false ? `<img src="${h(url)}" alt="${h(alt)}" loading="lazy" decoding="async">` : `<span class="ca-missing">${icon('image')}<span>${h(text('missing'))}</span></span>`;
  }
  function mediaCard(row,{role='',approved=false}={}) {
    if(!safeId(row?.assetId))return '';
    mediaById.set(row.assetId,{...mediaById.get(row.assetId),...row});
    const title=role?roleText(role):(row.roles||[]).map(roleText).join(' · ')||text('source');
    const provenance=text(row.provenance==='inherited'?'inheritedAsset':row.generated===true?'generatedAsset':row.generated===false?'existingAsset':'source');
    const dimensions=row.width&&row.height?`${row.width} × ${row.height}`:'—';
    return `<article class="ca-media-card${approved?' is-approved':''}${row.assetId===focusAssetId?' is-targeted':''}" data-ca-asset="${h(row.assetId)}"${row.assetId===focusAssetId?' aria-current="true"':''}>
      <button type="button" class="ca-image" data-ca-select="${h(row.assetId)}" aria-pressed="${row.assetId===focusAssetId}" aria-label="${h(text('details')+' · '+title)}">${image(row,{alt:title})}</button>
      <div class="ca-media-copy"><strong title="${h(title)}">${h(title)}</strong><span class="ca-media-status">${h(approved?text(view==='trash'?'approvedBeforeDelete':'current'):dateText(row.createdAt)||text('review'))}</span><small class="ca-media-origin" title="${h(provenance)}">${h(provenance)}</small><small class="ca-file-name" title="${h(row.file||text('fileUnknown'))}">${h(row.file||text('fileUnknown'))}</small><small class="ca-media-dimensions"${row.width&&row.height?'':` title="${h(text('dimensionsUnknown'))}"`}>${h(dimensions)}</small></div>
      <div class="ca-media-actions">${detailLink(row,true)}${previewButton(row,true)}</div>
      </article>`;
  }
  function listCard(row,compact=false) {
    if(!safeId(row?.id))return '';
    const draft=row.identityStatus==='draft'&&!row.archived;
    return `<button type="button" class="${compact?'ca-character-row':'ca-character-card'}" data-ca-character="${h(row.id)}" aria-pressed="${row.id===characterId}">
      <span class="ca-character-image">${image(row.preview||row.canonical,{alt:row.name||text('unnamed')})}</span>
      <span class="ca-character-copy"><strong>${h(row.name||text('unnamed'))}</strong><span>${h(text(row.archived?'archived':view==='trash'?'inTrash':draft?'draft':'approvedCount',{count:row.approvedCount||0}))}</span><small>${h(text(draft?'candidateCount':'generatedCount',{count:draft?row.candidateCount||0:row.generatedCount||0}))}</small></span></button>`;
  }
  function renderList() {
    if(!root)return;
    const key=JSON.stringify([items,characterId,view]);
    if(key!==listKey){listKey=key;el('[data-ca-characters]').innerHTML=items.map(row=>listCard(row,true)).join('');}
    el('[data-ca-list-feedback]').innerHTML=listError?`<p role="alert">${h(text('error'))}</p>${button(text('retry'),'refresh')}`:'';
    el('[data-ca-count]').textContent=text('count',{count:total});
    el('[data-ca-list-more]').hidden=listBusy||items.length>=total;
    el('[data-ca-list-refresh]').disabled=listBusy;
    const trash=el('[data-ca-trash]');trash.setAttribute('aria-pressed',String(view==='trash'));trash.innerHTML=icon(view==='trash'?'chevron-left':'trash-2')+' '+h(text(view==='trash'?'backLibrary':'trash'));
    el('[data-ca-all]').textContent=text(view==='trash'?'allTrash':'all');
    if(!characterId)renderOverview();
  }
  function renderOverview() {
    const key=JSON.stringify(['overview',items,listError,listBusy,view]);if(key===contentKey)return;contentKey=key;
    mediaById.clear();el('.character-assets')?.setAttribute('data-ca-active','false');
    el('[data-ca-content]').innerHTML=items.length?`<section class="ca-overview"><header class="ca-section-heading"><h2>${h(text(view==='trash'?'trash':'characters'))}</h2><span>${h(text('count',{count:total}))}</span></header>${view==='trash'?`<p class="ca-hint">${h(text('trashHelp'))}</p>`:''}<div class="ca-character-grid">${items.map(row=>listCard(row)).join('')}</div></section>`:`<div class="ca-empty"><span class="ca-empty-icon">${icon(view==='trash'?'trash-2':'image')}</span><h2>${h(text(listError?'error':query?'noMatches':view==='trash'?'emptyTrash':'empty'))}</h2><p>${h(text(view==='trash'?'trashHelp':'emptyHelp'))}</p>${listError?button(text('retry'),'refresh'):''}</div>`;
    if(listBusy&&!items.length)showLoading();
  }
  function showLoading() {
    const content=el('[data-ca-content]');if(content)content.replaceChildren(createWorkspaceLoading({document:root.ownerDocument,label:text('loading')}));
  }
  function renderDetail() {
    if(!payload||!root)return;
    const key=JSON.stringify([payload.character,payload.canonical,payload.preview,payload.approved,history,historyTotal,payload.generatedCount,payload.history?.generatedCount,view,restoring,historyFilter]);
    if(key===contentKey)return;
    contentKey=key;mediaById.clear();
    const character=payload.character,draft=character.identityStatus==='draft'&&!character.archived,headerImage=payload.canonical||payload.preview,headerLabel=text(character.archived?'archived':draft?'candidatePreview':character.representativePending?'sourceRepresentative':'baseline'),approved=(Array.isArray(payload.approved)?payload.approved:[]).filter(row=>[...coreRoles,...CHARACTER_BODY_REFERENCE_ROLES].includes(row.role));
    const core=approved.filter(row=>coreRoles.includes(row.role)),extra=approved.filter(row=>CHARACTER_BODY_REFERENCE_ROLES.includes(row.role));
    if(headerImage?.assetId)mediaById.set(headerImage.assetId,headerImage);for(const row of history)mediaById.set(row.assetId,row);
    el('.character-assets')?.setAttribute('data-ca-active','true');
    const filters=[['all',getLocale()==='ko'?'전체':'All'],['candidate',getLocale()==='ko'?'얼굴 후보':'Face candidates'],['replaced',getLocale()==='ko'?'교체된 참조':'Replaced references'],['generated',getLocale()==='ko'?'생성된 이미지':'Generated images'],['existing',text('existingAsset')]];
    el('[data-ca-content]').innerHTML=`<div class="ca-detail-layout"><div class="ca-detail-main"><div class="ca-v2-breadcrumb">${button(text('all'),'all')}<span aria-hidden="true">›</span><strong>${h(character.name||text('unnamed'))}</strong></div><header class="ca-character-heading">
      <a class="ca-baseline${headerImage?.assetId===focusAssetId?' is-targeted':''}" href="#assets/images?asset=${encodeURIComponent(headerImage?.assetId||'')}" data-ca-details="${h(headerImage?.assetId||'')}" data-ca-summary-asset="${h(headerImage?.assetId||'')}" aria-label="${h(text('details')+' · '+headerLabel)}">${image(headerImage,{large:true,alt:headerLabel})}</a>
      <div class="ca-character-info"><div class="ca-title-copy"><span class="ca-eyebrow">${h(text(character.archived?'archived':view==='trash'?'inTrash':draft?'draft':character.representativePending?'sourceRepresentative':character.parentId?'parent':'baseline'))}</span><h2>${h(character.name||text('unnamed'))}</h2><p class="ca-character-counts"><span>${draft?h(text('candidateCount',{count:character.candidateCount||0})):h(text('approvedCount',{count:approved.length}))}</span><span>${h(text('generatedCount',{count:Number(payload.generatedCount??payload.history?.generatedCount)||0}))}</span></p>${draft?`<p>${h(text('draftHelp'))}</p>`:character.representativePending?`<p>${h(text('sourceRepresentativeHelp'))}</p>`:''}</div>
      ${appearanceDetails(character)}
      <div class="ca-character-actions"><div class="ca-main-actions">${view!=='trash'?`<a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(character.id)}">${h(text('openComposer'))} ${icon('arrow-up-right')}</a>`:''}${detailLink(headerImage)}${previewButton(headerImage)}</div><div class="ca-lifecycle-actions">${button(text('refresh'),'refresh')}${character.canRestore?button(text('restore'),'restore',restoring?'disabled':''):view!=='trash'?button(text('moveToTrash'),'trash-character',restoring?'disabled':''):''}${character.canPermanentlyDelete?`<button type="button" class="button asset-delete-danger" data-ca-action="permanent-delete">${h(text('permanentDelete'))}</button>`:''}</div></div></div></header>
      ${view==='trash'?`<p class="ca-trash-notice">${h(text(character.archived?'archiveHelp':'deletedHelp'))}</p>`:''}
      <p class="ca-read-error" data-ca-detail-error role="status" hidden></p>
      ${!character.archived&&!draft?`<section class="ca-approved"><header class="ca-section-heading"><h2>${h(text(view==='trash'?'approvedBeforeDelete':'approved'))}</h2><span>${core.length} / 7</span></header><p class="ca-hint">${h(text(view==='trash'?'deletedHelp':'approvedHelp'))}</p>
      <div class="ca-approved-rows">${core.length?`<div class="ca-reference-grid">${core.map(row=>mediaCard(row,{role:row.role,approved:true})).join('')}</div>`:`<p class="ca-hint">${h(text('noApproved'))}</p>`}
      ${extra.length?`<details class="ca-optional" open><summary>${h(text('optional',{count:extra.length}))}</summary><div class="ca-reference-grid">${extra.map(row=>mediaCard(row,{role:row.role,approved:true})).join('')}</div></details>`:''}</div></section>`:''}
      <section class="ca-history"><header class="ca-section-heading"><h2>${h(text(draft?'candidateHistory':'history'))}</h2><span>${historyTotal}</span></header><p class="ca-hint">${h(text(draft?'candidateHistoryHelp':'historyHelp'))}</p><nav class="ca-history-filters" aria-label="${h(text('history'))}">${filters.map(([value,label])=>`<button type="button" data-ca-filter="${value}" aria-pressed="${historyFilter===value}">${h(label)} <small>${characterAssetHistoryRows(history,value,approved).length}</small></button>`).join('')}</nav><p class="ca-hint ca-target-feedback" data-ca-target-feedback role="status" hidden></p>
      ${history.length?`<div class="ca-history-grid">${characterAssetHistoryRows(history,historyFilter,approved).map(row=>mediaCard(row,{approved:approved.some(value=>value.assetId===row.assetId)})).join('')}</div>`:`<p class="ca-hint">${h(text('noHistory'))}</p>`}
      ${button(text('more'),'history-more',`data-ca-history-more${history.length>=historyTotal?' hidden':''}`)}</section></div><aside class="ca-inspector" data-ca-inspector></aside></div>`;
    renderInspector();renderDetailError();markTarget();
  }
  function renderInspector(){
    const holder=el('[data-ca-inspector]');if(!holder)return;
    const row=mediaById.get(focusAssetId);holder.dataset.collapsed=String(!row);el('.ca-detail-layout')?.setAttribute('data-inspector-open',String(Boolean(row)));
    if(!row){holder.innerHTML=`<span class="ca-inspector-rail-label">${h(text('details'))}</span>`;return;}
    const approved=(payload.approved||[]).find(value=>value.assetId===row.assetId),current=(payload.approved||[]).find(value=>value.assetId!==row.assetId&&(row.roles||[]).includes(value.role));
    const title=(row.roles||[]).map(roleText).join(' · ')||text('baseline'),details=inspectorDetails.get(row.assetId),prompt=details?.originalMetadata?.positive||details?.metadata?.positive;
    holder.innerHTML=`<header><h3>${h(getLocale()==='ko'?'선택한 이미지':'Selected image')}</h3>${button(getLocale()==='ko'?'닫기':'Close','close-inspector')}</header><div class="ca-inspector-scroll"><div class="ca-inspector-image">${image(row,{large:true,alt:title})}<span class="ca-inspector-status${approved?' is-approved':''}">${h(text(approved?'current':'review'))}</span></div><h3>${h(title)}</h3><p class="ca-hint">${h(dateText(row.createdAt))}${row.width&&row.height?' · '+row.width+' × '+row.height:''}${row.format?' · '+h(row.format.toUpperCase()):''}</p><dl class="ca-inspector-facts"><div><dt>${h(text('source'))}</dt><dd>${h(text(row.provenance==='inherited'?'inheritedAsset':row.generated===true?'generatedAsset':row.generated===false?'existingAsset':'source'))}</dd></div>${current?`<div><dt>${h(getLocale()==='ko'?'지금 승인된 것':'Currently approved')}</dt><dd><button type="button" data-ca-select="${h(current.assetId)}">${h(roleText(current.role))} ${icon('chevron-right')}</button></dd></div>`:''}</dl><h4>${h(text('prompt'))}</h4><p class="ca-inspector-prompt">${h(prompt||text(inspectorBusy?'loading':'noPrompt'))}</p></div><footer>${previewButton(row)}${detailLink(row)}${view!=='trash'?`<a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(characterId)}">${h(text('openComposer'))}</a>`:''}<p>${h(getLocale()==='ko'?'승인 교체는 캐릭터 컴포저에서 합니다.':'Change approved references in Character Composer.')}</p></footer>`;
  }
  async function selectImage(id){
    if(!mediaById.has(id))return;focusAssetId=id;targetScrollPending=false;inspectorRead?.abort();inspectorBusy=!inspectorDetails.has(id);renderInspector();
    root.querySelectorAll('.ca-media-card').forEach(card=>{const selected=card.dataset.caAsset===id;card.classList.toggle('is-targeted',selected);card.querySelector('[data-ca-select]')?.setAttribute('aria-pressed',String(selected));});
    if(!inspectorBusy)return;const controller=inspectorRead=new AbortController(),own=characterId;
    try{const data=await get('/api/gallery/images/'+encodeURIComponent(id),controller);if(root&&!controller.signal.aborted&&characterId===own&&focusAssetId===id&&data.id===id){inspectorDetails.set(id,data);while(inspectorDetails.size>32)inspectorDetails.delete(inspectorDetails.keys().next().value);}}
    catch{/* Asset details remains the recovery path for unavailable metadata. */}
    finally{if(root&&characterId===own&&focusAssetId===id&&!controller.signal.aborted){inspectorBusy=false;renderInspector();}}
  }
  function markTarget() {
    if(!focusAssetId||!root)return;
    const target=el('.ca-media-card[data-ca-asset="'+focusAssetId+'"]')||el('[data-ca-summary-asset="'+focusAssetId+'"]'),feedback=el('[data-ca-target-feedback]');
    if(feedback){feedback.hidden=Boolean(target);feedback.textContent=target?'':text('targetNotLoaded');}
    if(target&&targetScrollPending){const optional=target.closest('details');if(optional)optional.open=true;target.scrollIntoView?.({block:'nearest',inline:'nearest'});targetScrollPending=false;}
  }
  function renderDetailError(){const feedback=el('[data-ca-detail-error]');if(feedback){feedback.hidden=!detailError&&!restoreError;feedback.textContent=restoreError?text('restoreError'):detailError?text('error'):'';}}
  async function get(url,controller) {
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{const response=await fetcher(url,{signal:controller.signal,headers:{Accept:'application/json'}});if(!response.ok)throw new Error('character-assets-read-failed');return await response.json();}
    finally{clearTimeout(timeout);}
  }
  async function loadList({append=false,quiet=false}={}) {
    if(!root||quiet&&listBusy)return;
    listRead?.abort();const controller=listRead=new AbortController(),epoch=++listEpoch;
    listBusy=true;listError=false;if(!quiet)renderList();
    try{const data=await get('/api/character-assets?'+new URLSearchParams({offset:String(append?items.length:0),limit:String(quiet?Math.min(120,Math.max(40,items.length)):40),q:query,view}),controller);
      if(!root||epoch!==listEpoch)return;
      const rows=(data.items||[]).filter(row=>safeId(row.id));
      items=[...new Map([...(append?items:[]),...rows].map(row=>[row.id,row])).values()];
      total=Number(data.total)||0;
    }catch{if(root&&epoch===listEpoch&&!controller.signal.aborted)listError=true;}
    finally{if(root&&epoch===listEpoch){listBusy=false;renderList();}}
  }
  async function loadDetail(id,{append=false,quiet=false}={}) {
    if(!safeId(id)||!root||quiet&&detailBusy)return;
    detailRead?.abort();const controller=detailRead=new AbortController(),epoch=++detailEpoch;
    detailBusy=true;detailError=false;
    if(!quiet&&!append){payload=null;history=[];historyTotal=0;contentKey='';showLoading();}
    try{let wanted=quiet?Math.max(60,history.length):60,rebase=false;const firstLimit=Math.min(120,wanted);
      const readPage=(offset,limit)=>get('/api/character-assets/'+encodeURIComponent(id)+'?'+new URLSearchParams({offset:String(offset),limit:String(limit),view}),controller);
      let data=await readPage(append?history.length:0,firstLimit);
      if(!root||epoch!==detailEpoch||id!==characterId||!safeId(data.character?.id))return;
      if(append&&payload&&data.revision!==payload.revision){
        rebase=true;wanted=history.length+60;data=await readPage(0,Math.min(120,wanted));
        if(!root||epoch!==detailEpoch||id!==characterId||!safeId(data.character?.id))return;
      }
      const rows=Array.isArray(data.history?.items)?[...data.history.items]:[],nextTotal=Number(data.history?.total)||0;
      const baseOffset=append&&!rebase?history.length:0;
      const targetInPage=()=>!focusAssetId||data.canonical?.assetId===focusAssetId||(data.approved||[]).some(row=>row.assetId===focusAssetId)||rows.some(row=>row.assetId===focusAssetId)||append&&!rebase&&history.some(row=>row.assetId===focusAssetId);
      let targetPages=0;
      while((quiet||rebase)&&rows.length<Math.min(wanted,nextTotal)||!targetInPage()&&baseOffset+rows.length<nextTotal&&targetPages<8){
        const lookingForTarget=!targetInPage(),page=await readPage(baseOffset+rows.length,lookingForTarget?Math.min(120,nextTotal-baseOffset-rows.length):Math.min(120,wanted-rows.length));
        if(!root||epoch!==detailEpoch||id!==characterId)return;
        if(page.revision!==data.revision||page.character?.id!==data.character.id||!Array.isArray(page.history?.items)||!page.history.items.length)throw new Error('character-assets-snapshot-changed');
        rows.push(...page.history.items);
        if(lookingForTarget)targetPages++;
      }
      payload=data;history=[...new Map([...(append&&!rebase?history:[]),...rows].map(row=>[row.assetId,row])).values()];historyTotal=nextTotal;renderDetail();
    }catch{if(root&&epoch===detailEpoch&&!controller.signal.aborted){detailError=true;if(payload)renderDetailError();else{contentKey='';el('[data-ca-content]').innerHTML=`<div class="ca-empty"><h2>${h(text('error'))}</h2>${button(text('retry'),'retry-detail')}</div>`;}}}
    finally{if(root&&epoch===detailEpoch){detailBusy=false;const more=el('[data-ca-history-more]');if(more)more.disabled=false;}}
  }
  function readRoute(){const [route,search='']=win.location.hash.split('?'),query=new URLSearchParams(search);return route==='#assets/characters'?{id:query.get('character')||'',asset:query.get('asset')||'',view:query.get('view')==='trash'?'trash':'active'}:{id:'',asset:'',view:'active'};}
  function select(id,{write=true,nextView=view,asset=''}={}) {
    if(id&&!safeId(id))return;
    const nextAsset=safeId(asset)?asset:'';
    if(id===characterId&&payload&&nextView===view&&nextAsset===focusAssetId)return;
    const sameCharacter=id===characterId&&payload&&nextView===view;if(!sameCharacter)historyFilter='all';
    const changedView=nextView!==view;
    preview.close();detailRead?.abort();detailEpoch++;detailBusy=false;characterId=id;focusAssetId=nextAsset;targetScrollPending=Boolean(nextAsset);view=nextView;contentKey='';restoreError=false;
    if(!sameCharacter){payload=null;history=[];}
    if(changedView){clearTimeout(searchTimer);listRead?.abort();listEpoch++;listBusy=false;items=[];total=0;query='';el('[data-ca-search]').value='';}
    if(write){const params=new URLSearchParams();if(id)params.set('character',id);if(nextAsset)params.set('asset',nextAsset);if(view==='trash')params.set('view','trash');const hash='#assets/characters'+(params.size?'?'+params:'');if(hash!==win.location.hash)win.history.pushState(win.history.state,'',hash);}
    el('[data-ca-all]').hidden=!id;renderList();
    if(changedView)void loadList();
    if(id){if(sameCharacter)renderDetail();void loadDetail(id,{quiet:Boolean(sameCharacter)});}else renderOverview();
  }
  async function restore() {
    const request=restoreRequest;restoreRequest=null;el('[data-ca-restore-dialog]')?.close();
    if(!request||restoring)return;
    restoring=true;restoreError=false;renderDetail();
    try{await characterApi.lifecycle({revision:request.revision,id:request.id,action:request.action});if(!root||characterId!==request.id||view!==request.view)return;select(request.action==='restore'?request.id:'',{nextView:'active'});void loadList();}
    catch{if(root&&characterId===request.id&&view===request.view){restoreError=true;renderDetailError();void loadDetail(characterId,{quiet:true});}}
    finally{restoring=false;if(root)renderDetail();}
  }
  function askLifecycle(action) {
    restoreRequest={id:payload.character.id,revision:payload.revision,action,view};
    const dialog=el('[data-ca-restore-dialog]');dialog.querySelector('h2').textContent=text(action==='restore'?'restoreTitle':'trashTitle');
    dialog.querySelector('p').textContent=text(action==='restore'?'restoreHelp':'trashConfirmHelp');
    dialog.querySelector('[data-ca-action="confirm-restore"]').textContent=text(action==='restore'?'restore':'moveToTrash');dialog.showModal();
  }
  async function deletePermanently() {
    if(!payload?.character.canPermanentlyDelete||permanentDeletion.isOpen())return;
    const snapshot={id:characterId,revision:payload.revision,title:payload.character.name};
    const result=await permanentDeletion.open(snapshot);
    if(!root)return;
    if(result.kind==='deleted'){select('',{nextView:'trash'});void loadList();}
    else if(result.kind==='incomplete'){void loadList();if(characterId)void loadDetail(characterId,{quiet:true});}
  }
  function schedule(){clearTimeout(timer);if(!root)return;timer=setTimeout(async()=>{if(!root)return;if(root.ownerDocument.visibilityState!=='hidden'){await Promise.allSettled([loadList({quiet:true}),characterId?loadDetail(characterId,{quiet:true}):Promise.resolve()]);}schedule();},5000);}
  function mount(target) {
    unmount();root=target;win=target.ownerDocument.defaultView;events=new win.AbortController();const {signal}=events;
    items=[];total=0;query='';characterId='';focusAssetId='';targetScrollPending=false;payload=null;listKey=contentKey='';view=readRoute().view;restoreError=false;
    root.innerHTML=`<section class="character-assets"><header class="ca-heading studio-heading"><div><span class="studio-kicker">${h(text('kicker'))}</span><h1>${h(text('title'))}</h1></div><p>${h(text('description'))}</p></header>
      <div class="ca-layout" ${navigation.layoutAttributes()}>
      ${navigation.render({id:'ca-character-navigation',label:text('characters'),className:'ca-navigation',icon,escapeHtml:h,
        headerActions:`<button type="button" class="panel-header-toggle" data-ca-action="refresh" data-ca-list-refresh aria-label="${h(text('refresh'))}" title="${h(text('refresh'))}">${icon('refresh-cw')}</button>`,
        content:`<label class="ca-search"><span class="sr-only">${h(text('search'))}</span><input type="search" data-ca-search maxlength="200" placeholder="${h(text('search'))}"></label><button type="button" class="ca-all" data-ca-action="all" data-ca-all hidden>${icon('chevron-left')} ${h(text('all'))}</button><div data-ca-characters class="ca-character-list"></div><div data-ca-list-feedback class="ca-feedback"></div>`,
        actions:`<div class="ca-list-footer"><span data-ca-count class="ca-hint"></span>${button(text('more'),'list-more','data-ca-list-more hidden')}</div><button type="button" class="ca-trash-toggle" data-ca-action="trash" data-ca-trash aria-pressed="false">${icon('trash-2')} ${h(text('trash'))}</button>`})}
      ${navigation.renderResizeGap({id:'ca-character-navigation'})}<main class="ca-content" data-ca-content></main></div>
      <dialog class="ca-restore-dialog" data-ca-restore-dialog aria-labelledby="ca-restore-title"><h2 id="ca-restore-title">${h(text('restoreTitle'))}</h2><p>${h(text('restoreHelp'))}</p><div>${button(text('cancel'),'cancel-restore')}${button(text('restore'),'confirm-restore')}</div></dialog></section>`;
    navigation.mount(root,{signal});
    root.addEventListener('click',event=>{
      const target=event.target.closest('[data-ca-character],[data-ca-preview],[data-ca-details],[data-ca-action],[data-ca-select],[data-ca-filter]');if(!target)return;
      if(target.hasAttribute('data-ca-select')){void selectImage(target.dataset.caSelect);return;}
      if(target.hasAttribute('data-ca-filter')){historyFilter=target.dataset.caFilter;contentKey='';renderDetail();return;}
      if(target.hasAttribute('data-ca-character')){select(target.dataset.caCharacter);return;}
      if(target.hasAttribute('data-ca-details')){if(typeof openMedia==='function'){event.preventDefault();openMedia(target.dataset.caDetails,{mediaType:'image',origin:target.closest('.ca-media-card,.ca-character-heading')||target});}return;}
      if(target.hasAttribute('data-ca-preview')){const row=mediaById.get(target.dataset.caPreview);if(row)preview.open({...row,mediaType:'image',title:(row.roles||[]).map(roleText).join(' · ')||text('baseline')},{origin:target});return;}
      const action=target.dataset.caAction;
      if(action==='all')select('');
      else if(action==='close-inspector'){inspectorRead?.abort();inspectorBusy=false;focusAssetId='';renderInspector();root.querySelectorAll('.ca-media-card.is-targeted').forEach(card=>card.classList.remove('is-targeted'));}
      else if(action==='trash')select('',{nextView:view==='trash'?'active':'trash'});
      else if(action==='restore'&&payload?.character.canRestore&&!restoring)askLifecycle('restore');
      else if(action==='trash-character'&&payload&&view==='active'&&!restoring)askLifecycle('trash');
      else if(action==='permanent-delete')void deletePermanently();
      else if(action==='confirm-restore')void restore();
      else if(action==='cancel-restore'){restoreRequest=null;el('[data-ca-restore-dialog]').close();}
      else if(action==='refresh'){void loadList();if(characterId)void loadDetail(characterId,{quiet:true});}
      else if(action==='list-more')void loadList({append:true});
      else if(action==='retry-detail')void loadDetail(characterId);
      else if(action==='history-more'){target.disabled=true;void loadDetail(characterId,{append:true});}
    },{signal});
    root.addEventListener('input',event=>{if(!event.target.matches('[data-ca-search]'))return;query=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadList(),250);},{signal});
    const onRoute=()=>{if(win.location.hash.split('?')[0]==='#assets/characters'){const route=readRoute();select(route.id,{write:false,nextView:route.view,asset:route.asset});}};
    win.addEventListener('hashchange',onRoute,{signal});win.addEventListener('popstate',onRoute,{signal});
    root.addEventListener('error',event=>{
      if(event.target.tagName!=='IMG'||!event.target.closest('.ca-character-image,.ca-image,.ca-baseline'))return;
      const fallback=root.ownerDocument.createElement('span');fallback.className='ca-missing';fallback.textContent=text('missing');event.target.replaceWith(fallback);
    },{capture:true,signal});
    const {id,asset}=readRoute();void loadList();if(id)select(id,{write:false,asset});schedule();
  }
  function unmount(){clearTimeout(timer);clearTimeout(searchTimer);listRead?.abort();detailRead?.abort();inspectorRead?.abort();listEpoch++;detailEpoch++;preview.close();permanentDeletion.unmount();navigation.dispose();events?.abort();root=win=events=null;payload=null;mediaById.clear();listBusy=detailBusy=false;restoreRequest=null;}
  return {mount,unmount};
}
