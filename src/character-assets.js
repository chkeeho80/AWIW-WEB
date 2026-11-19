import { t, getLocale } from './i18n.js';
import './locales/character-assets.js';
import './locales/character-studio.js';
import { createProductionMediaPreview, productionPreviewMediaUrl } from './production-media-preview.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterFaceSimilarity, characterFaceComparisonContext, characterFaceComparisonPresentation } from './character-face-similarity.js';
import { CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_EXPRESSION_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, APPEARANCE_GROUPS } from './character-studio-state.js';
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
  const faceSimilarity=createCharacterFaceSimilarity({api:characterApi,onChange:()=>paintFaceScores()});
  let root=null,win=null,events=null,timer=null,searchTimer=null,listRead=null,detailRead=null;
  let items=[],total=0,query='',characterId='',focusAssetId='',targetScrollPending=false,payload=null,history=[],historyTotal=0,listBusy=false,detailBusy=false,historyFilter='all',inspectorRead=null,inspectorBusy=false;
  let listEpoch=0,detailEpoch=0,listKey='',contentKey='',listError=false,detailError=false,view='active',restoring=false,restoreRequest=null,restoreError=false;
  let statusFilter='all',listSort='recent',overviewRead=null,overviewKey='',overviewEpoch=0,listRevision='';
  const overviewDetails=new Map();
  const miniRoles=[...CHARACTER_BASE_REFERENCE_ROLES,...CHARACTER_EXPRESSION_REFERENCE_ROLES];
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
  function mediaCard(row,{role='',approved=false,optional=false,divider=false}={}) {
    if(!safeId(row?.assetId))return '';
    mediaById.set(row.assetId,{...mediaById.get(row.assetId),...row});
    const title=role?roleText(role):(row.roles||[]).map(roleText).join(' · ')||text('source');
    const provenance=text(row.provenance==='inherited'?'inheritedAsset':row.generated===true?'generatedAsset':row.generated===false?'existingAsset':'source');
    const dimensions=row.width&&row.height?`${row.width} × ${row.height}`:'—';
    return `<article class="ca-media-card${approved?' is-approved':''}${optional?' is-optional':''}${divider?' ca-reference-divider':''}${row.assetId===focusAssetId?' is-targeted':''}" data-ca-asset="${h(row.assetId)}"${row.assetId===focusAssetId?' aria-current="true"':''}>
      <button type="button" class="ca-image" data-ca-select="${h(row.assetId)}" aria-pressed="${row.assetId===focusAssetId}" aria-label="${h(text('details')+' · '+title)}">${image(row,{alt:title})}</button>
      <div class="ca-media-copy"><strong title="${h(title)}">${h(title)}</strong><span class="ca-media-status">${h(approved?text(view==='trash'?'approvedBeforeDelete':'current'):dateText(row.createdAt)||text('review'))}</span><span data-ca-face-score data-face-role="${h(role)}" data-face-asset="${h(row.assetId)}">${faceScoreView(row,role)}</span><small class="ca-media-origin" title="${h(provenance)}">${h(provenance)}</small><small class="ca-file-name" title="${h(row.file||text('fileUnknown'))}">${h(row.file||text('fileUnknown'))}</small><small class="ca-media-dimensions"${row.width&&row.height?'':` title="${h(text('dimensionsUnknown'))}"`}>${h(dimensions)}</small></div>
      <div class="ca-media-actions">${detailLink(row,true)}${previewButton(row,true)}</div>
      </article>`;
  }
  const faceText=key=>t('characterStudio.'+key);
  const faceCanonicalId=()=>payload?.canonical?.assetId||'';
  function assetFaceRole(row,preferred=''){
    return preferred||faceSimilarity.state().data?.items?.find(item=>item.assetId===row?.assetId&&item.role!=='candidate')?.role
      ||(row?.roles||[]).find(role=>[...coreRoles,...CHARACTER_BODY_REFERENCE_ROLES].includes(role))
      ||((row?.roles||[]).includes('candidate')?'candidate':'');
  }
  function facePresentation(row,preferred=''){
    const role=assetFaceRole(row,preferred),state=faceSimilarity.state(),item=faceSimilarity.item(role,row?.assetId);
    if(!role||!preferred&&state.data&&!item&&row?.assetId!==faceCanonicalId())return {status:'not-compared',text:faceText('faceNotCurrent'),help:faceText('faceNotCurrentHelp'),view:'frontal'};
    return characterFaceComparisonPresentation({role,assetId:row?.assetId,canonicalId:faceCanonicalId(),state,item},faceText);
  }
  function faceScoreView(row,preferred=''){
    if(view==='trash'||payload?.character?.archived||payload?.character?.representativePending||!faceCanonicalId()||!row?.assetId)return '';
    const value=facePresentation(row,preferred);
    if(value.status==='not-compared'||!preferred&&!faceSimilarity.state().data)return '';
    return '<span class="ca-face-score" data-face-status="'+value.status+'" title="'+h(value.help)+'">'+h(value.score?faceText(value.view==='profile'?'faceSideShort':'faceShort')+' '+value.score:value.text)+'</span>';
  }
  function facePanelView(row){
    if(view==='trash'||payload?.character?.archived||payload?.character?.representativePending||!faceCanonicalId())return '';
    const value=facePresentation(row),state=faceSimilarity.state(),comparable=!['back-view','representative','not-compared'].includes(value.status);
    const control=comparable?state.runtime?.ready?`<button type="button" class="button composer-icon-button" data-ca-action="face-refresh" title="${h(faceText('faceRefresh'))}" aria-label="${h(faceText('faceRefresh'))}"${state.loading||state.preparing?' disabled':''}>${icon('refresh-cw')}</button>`:button(faceText(state.preparing?'facePreparing':'facePrepare'),'face-prepare',state.loading||state.preparing||state.runtime?.canPrepare===false?'disabled':''):'';
    const viewLabel=faceText(value.view==='profile'?'faceProfile':value.view==='back'?'faceBackLabel':'faceFrontal');
    return '<header><strong>'+h(faceText('faceSimilarity'))+'</strong><span>'+h(viewLabel)+'</span>'+control+'</header><div class="ca-face-value">'+(value.score?'<strong>'+h(value.score)+'</strong><span>'+h(faceText('faceAgainstRepresentative'))+'</span>':'<span>'+h(value.text)+'</span>')+'</div><p>'+h(value.help)+'</p>';
  }
  function paintFaceScores(){
    if(!root||!payload||payload.character?.id!==characterId)return;
    for(const node of root.querySelectorAll('[data-ca-face-score]')){const row=mediaById.get(node.dataset.faceAsset);node.innerHTML=faceScoreView(row,node.dataset.faceRole);node.hidden=!node.innerHTML;}
    for(const node of root.querySelectorAll('[data-ca-face-panel]')){node.innerHTML=facePanelView(mediaById.get(node.dataset.faceAsset));node.hidden=!node.innerHTML;}
  }
  function syncFaceSimilarity(){
    const comparable=view==='active'&&payload?.character&&!payload.character.archived&&!payload.character.representativePending;
    const references=Object.fromEntries((payload?.approved||[]).map(row=>[row.role,{assetId:row.assetId}]));
    const candidates=history.filter(row=>(row.roles||[]).includes('candidate')).map(row=>({assetId:row.assetId}));
    faceSimilarity.setContext(comparable?characterFaceComparisonContext({id:characterId,canonicalId:faceCanonicalId(),references,candidates}):null);
    paintFaceScores();
  }
  const overviewCacheKey=row=>JSON.stringify([view,row.id,row.updatedAt||'',listRevision]);
  const listSummary=row=>overviewDetails.get(overviewCacheKey(row));
  function listStatus(row){
    if(['draft','source'].includes(row.identityStatus))return 'draft';
    const summary=listSummary(row);return summary?summary.coreCount===coreRoles.length?'ready':'working':'checking';
  }
  function listCard(row,compact=false) {
    if(!safeId(row?.id))return '';
    const draft=row.identityStatus==='draft'&&!row.archived;
    if(compact)return `<button type="button" class="ca-character-row" data-ca-character="${h(row.id)}" aria-pressed="${row.id===characterId}">
      <span class="ca-character-image">${image(row.preview||row.canonical,{alt:row.name||text('unnamed')})}</span>
      <span class="ca-character-copy"><strong>${h(row.name||text('unnamed'))}</strong><span>${h(text(row.archived?'archived':view==='trash'?'inTrash':draft?'draft':'approvedCount',{count:row.approvedCount||0}))}</span><small>${h(text(draft?'candidateCount':'generatedCount',{count:draft?row.candidateCount||0:row.generatedCount||0}))}</small></span></button>`;
    const summary=listSummary(row),status=listStatus(row),count=summary?new Set(summary.approved.map(value=>value.role)).size:undefined,optional=0;
    const parent=items.find(item=>item.id===row.parentId),label=row.archived?text('archived'):view==='trash'?text('inTrash'):status==='draft'?text('draft'):count===undefined?text('checkingReferences'):text('coreCount',{count})+(optional?' · '+text('optionalCount',{count:optional}):'');
    return `<button type="button" class="ca-character-card${status==='draft'?' is-draft':''}" data-ca-character="${h(row.id)}" aria-pressed="${row.id===characterId}" data-ca-status="${status}"><span class="ca-character-image">${image(row.preview||row.canonical,{alt:row.name||text('unnamed')})}${row.parentId?`<span class="ca-version-badge">${h(text('parent'))}</span>`:''}</span><span class="ca-card-title"><strong>${h(row.name||text('unnamed'))}</strong><span class="ca-card-status" data-status="${status}">${h(label)}</span></span><span class="ca-card-meta" title="${h([parent?text('derivedFrom',{name:parent.name||text('unnamed')}):'',dateText(row.updatedAt)].filter(Boolean).join(' · '))}">${h([parent?text('derivedFrom',{name:parent.name||text('unnamed')}):'',text(draft?'candidateCount':'generatedCount',{count:draft?row.candidateCount||0:row.generatedCount||0}),dateText(row.updatedAt)].filter(Boolean).join(' · '))}</span><span class="ca-mini-references" aria-label="${h(text('miniReferences'))}">${miniRoles.filter(role=>coreRoles.includes(role)||summary?.approved.some(value=>value.role===role)).map(role=>{const reference=summary?.approved.find(value=>value.role===role);return `<span class="ca-mini-reference${reference?' is-approved':''}" data-ca-mini-role="${role}" title="${h(roleText(role)+' · '+text(reference?'current':summary?'noView':'checkingReferences'))}">${reference?image(reference,{alt:roleText(role)}):''}</span>`;}).join('')}</span></button>`;
  }
  function renderList() {
    if(!root)return;
    el('[data-ca-list-feedback]').innerHTML=listError?`<p role="alert">${h(text('error'))}</p>${button(text('retry'),'refresh')}`:'';
    el('[data-ca-count]').textContent=text('count',{count:total});
    el('[data-ca-list-more]').hidden=listBusy||items.length>=total;
    el('[data-ca-list-refresh]').disabled=listBusy;
    const trash=el('[data-ca-trash]');trash.setAttribute('aria-pressed',String(view==='trash'));trash.innerHTML=icon(view==='trash'?'chevron-left':'trash-2')+' '+h(text(view==='trash'?'backLibrary':'trash'));
    el('[data-ca-catalog-controls]').hidden=Boolean(characterId);
    el('[data-ca-overview-footer]').hidden=Boolean(characterId);
    el('[data-ca-status-tabs]').hidden=view==='trash';
    const counts={all:total,ready:0,working:0,draft:0};for(const row of items){const status=listStatus(row);if(Object.hasOwn(counts,status))counts[status]++;}
    for(const control of root.querySelectorAll('[data-ca-status-filter]')){control.setAttribute('aria-pressed',String(control.dataset.caStatusFilter===statusFilter));control.querySelector('small').textContent=counts[control.dataset.caStatusFilter];}
    el('[data-ca-status-scope]').textContent=text(items.length<total?'loadedStatuses':'referenceLegend',{count:items.length});
    if(!characterId)renderOverview();
  }
  function renderOverview() {
    const key=JSON.stringify(['overview',items,listError,listBusy,view,statusFilter,listSort,items.map(row=>listSummary(row))]);if(key===contentKey)return;contentKey=key;
    mediaById.clear();el('.character-assets')?.setAttribute('data-ca-active','false');
    const displayed=items.filter(row=>view==='trash'||statusFilter==='all'||listStatus(row)===statusFilter).slice();
    if(listSort==='name')displayed.sort((a,b)=>(a.name||'').localeCompare(b.name||'',getLocale()));
    const create=view==='trash'?'':`<a class="ca-character-card ca-new-character" href="#composer/character-studio"><span>${icon('plus')}</span><strong>${h(text('createCharacter'))}</strong><small>${h(text('createHelp'))}</small></a>`;
    el('[data-ca-content]').innerHTML=items.length?`<section class="ca-overview">${view==='trash'?`<header class="ca-section-heading"><h2>${h(text('trash'))}</h2></header><p class="ca-hint">${h(text('trashHelp'))}</p>`:''}<div class="ca-character-grid">${displayed.map(row=>listCard(row)).join('')}${create}</div>${!displayed.length?`<p class="ca-hint">${h(text('noStatusMatches'))}</p>`:''}</section>`:`<div class="ca-empty"><span class="ca-empty-icon">${icon(view==='trash'?'trash-2':'image')}</span><h2>${h(text(listError?'error':query?'noMatches':view==='trash'?'emptyTrash':'empty'))}</h2><p>${h(text(view==='trash'?'trashHelp':'emptyHelp'))}</p>${listError?button(text('retry'),'refresh'):create}</div>`;
    if(listBusy&&!items.length)showLoading();
  }
  function showLoading() {
    const content=el('[data-ca-content]');if(content)content.replaceChildren(createWorkspaceLoading({document:root.ownerDocument,label:text('loading')}));
  }
  // A character's angle set (made on a Director canvas from two videos of them turning their head): their face every fifteen
  // degrees from one side to the other, and the two videos. Shown here so it can be seen what a turned face is drawn from.
  async function paintAngles(characterId){const box=document.querySelector(`[data-ca-angles="${CSS.escape(characterId)}"]`);if(!box)return;
    let set=null;try{const response=await fetch('/api/canvas/angles/'+encodeURIComponent(characterId),{headers:{'x-awiw-request':'1'}});if(response.ok)set=await response.json();}catch{}
    if(!box.isConnected)return;const data=set?.data||set;
    if(!data?.pictures?.length){box.innerHTML=`<p class="ca-hint">${h(text('ownAnglesNone'))}</p>`;return;}
    const count=document.querySelector('[data-ca-angle-count]');if(count)count.textContent=`${data.pictures.length}`;
    const url=file=>`/api/canvas/angles/${encodeURIComponent(characterId)}/${encodeURIComponent(file)}?v=${encodeURIComponent(data.madeAt||'')}`;
    const label=row=>row.target===0?text('angleFront'):text(row.target<0?'angleLeft':'angleRight',{a:Math.abs(row.target)});
    box.innerHTML=`<p class="ca-hint">${h(text('ownAnglesHelp'))}</p><div class="ca-angle-row">${[...data.pictures].sort((a,b)=>a.target-b.target).map(row=>`<figure class="cs-angle${row.off?' is-off':''}"><a href="${url(row.file)}" target="_blank" rel="noopener"><img src="${url(row.file)}" alt="${h(label(row))}" loading="lazy"></a><figcaption>${h(label(row))}</figcaption><button type="button" class="cs-angle-use" data-ca-action="angle-use" data-value="${row.target}" aria-pressed="${!row.off}" title="${h(text('angleUseHint'))}">${h(text(row.off?'angleOff':'angleOn'))}</button></figure>`).join('')}</div>${data.videos?.length?`<h4 class="ca-angle-videos-title">${h(text('ownTurnVideos'))}</h4><div class="ca-angle-videos">${data.videos.map(row=>`<video src="${url(row.file)}" controls muted preload="metadata"></video>`).join('')}</div>`:''}`;}
  function renderDetail() {
    if(!payload||!root)return;
    const key=JSON.stringify([renaming,renameError,payload.character,payload.canonical,payload.preview,payload.approved,history,historyTotal,payload.generatedCount,payload.history?.generatedCount,view,restoring,historyFilter]);
    if(key===contentKey)return;
    contentKey=key;mediaById.clear();
    const character=payload.character,draft=character.identityStatus==='draft'&&!character.archived,headerImage=payload.preview||payload.canonical,headerLabel=text(character.archived?'archived':draft?'candidatePreview':character.representativePending?'sourceRepresentative':'baseline'),approved=(Array.isArray(payload.approved)?payload.approved:[]).filter(row=>[...coreRoles,...CHARACTER_BODY_REFERENCE_ROLES].includes(row.role));
    const core=approved.filter(row=>coreRoles.includes(row.role)),extra=approved.filter(row=>CHARACTER_EXPRESSION_REFERENCE_ROLES.includes(row.role)||CHARACTER_BODY_REFERENCE_ROLES.includes(row.role));
    if(headerImage?.assetId)mediaById.set(headerImage.assetId,headerImage);for(const row of history)mediaById.set(row.assetId,row);
    el('.character-assets')?.setAttribute('data-ca-active','true');
    const filters=[['all',getLocale()==='ko'?'전체':'All'],['candidate',getLocale()==='ko'?'얼굴 후보':'Face candidates'],['replaced',getLocale()==='ko'?'교체된 참조':'Replaced references'],['generated',getLocale()==='ko'?'생성된 이미지':'Generated images'],['existing',text('existingAsset')]];
    el('[data-ca-content]').innerHTML=`<div class="ca-detail-layout"><div class="ca-detail-main"><div class="ca-v2-breadcrumb">${button(text('all'),'all')}<span aria-hidden="true">›</span><strong>${h(character.name||text('unnamed'))}</strong></div><header class="ca-character-heading">
      <a class="ca-baseline${headerImage?.assetId===focusAssetId?' is-targeted':''}" href="#assets/images?asset=${encodeURIComponent(headerImage?.assetId||'')}" data-ca-details="${h(headerImage?.assetId||'')}" data-ca-summary-asset="${h(headerImage?.assetId||'')}" aria-label="${h(text('details')+' · '+headerLabel)}">${image(headerImage,{large:true,alt:headerLabel})}</a>
      <div class="ca-character-info"><div class="ca-title-copy"><span class="ca-eyebrow">${h(text(character.archived?'archived':view==='trash'?'inTrash':draft?'draft':character.representativePending?'sourceRepresentative':character.parentId?'parent':'baseline'))}</span>${renaming?`<form class="ca-rename" data-ca-rename><input data-ca-rename-input maxlength="160" value="${h(character.name||'')}" aria-label="${h(text('renameLabel'))}" required><button type="submit" class="button">${h(text('renameSave'))}</button>${button(text('cancel'),'rename-cancel')}</form>`:`<h2 class="ca-name">${h(character.name||text('unnamed'))}${view!=='trash'&&!character.archived?`<button type="button" class="ca-rename-button" data-ca-action="rename" title="${h(text('renameLabel'))}" aria-label="${h(text('renameLabel'))}">${icon('pencil')||'✎'}</button>`:''}</h2>`}${renameError?`<p class="ca-hint is-bad">${h(renameError)}</p>`:''}<p class="ca-character-counts"><span>${draft?h(text('candidateCount',{count:character.candidateCount||0})):h(text('approvedCount',{count:approved.length}))}</span><span>${h(text('generatedCount',{count:Number(payload.generatedCount??payload.history?.generatedCount)||0}))}</span></p>${draft?`<p>${h(text('draftHelp'))}</p>`:character.representativePending?`<p>${h(text('sourceRepresentativeHelp'))}</p>`:''}</div>
      ${appearanceDetails(character)}
      ${!character.archived&&!draft&&view!=='trash'?`<div class="ca-own-voice ca-profile-voice"><span class="ca-profile-label">${h(text('ownVoice'))}</span>${character.voice?.savedAt?`<audio controls preload="none" src="/api/canvas/voices/${encodeURIComponent(character.id)}?v=${encodeURIComponent(character.voice.savedAt)}"></audio>${character.voice.text?`<span class="ca-hint">“${h(character.voice.text)}”</span>`:''}`:`<span class="ca-hint">${h(text('ownVoiceNone'))}</span>`}</div>`:''}
      <div class="ca-character-actions"><div class="ca-main-actions">${view!=='trash'?`<a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(character.id)}">${h(text('openComposer'))} ${icon('arrow-up-right')}</a>`:''}${detailLink(headerImage)}${previewButton(headerImage)}</div><div class="ca-lifecycle-actions">${button(text('refresh'),'refresh')}${character.canRestore?button(text('restore'),'restore',restoring?'disabled':''):view!=='trash'?button(text('moveToTrash'),'trash-character',restoring?'disabled':''):''}${character.canPermanentlyDelete?`<button type="button" class="button asset-delete-danger" data-ca-action="permanent-delete">${h(text('permanentDelete'))}</button>`:''}</div></div></div></header>
      ${view==='trash'?`<p class="ca-trash-notice">${h(text(character.archived?'archiveHelp':'deletedHelp'))}</p>`:''}
      <p class="ca-read-error" data-ca-detail-error role="status" hidden></p>
      ${!character.archived&&!draft&&view!=='trash'?'<section class="ca-cover" data-ca-cover></section>':''}
      ${!character.archived&&!draft?`<section class="ca-approved"><header class="ca-section-heading"><h2>${h(text(view==='trash'?'approvedBeforeDelete':'approved'))}</h2><span>${core.length+extra.length}</span></header><p class="ca-hint">${h(text(view==='trash'?'deletedHelp':'approvedHelp'))}</p>
      ${!core.length?`<p class="ca-hint">${h(text('noApproved'))}</p>`:''}<div class="ca-approved-rows"><div class="ca-reference-grid" style="--ca-approved-columns:${Math.max(1,Math.min(9,core.length))}">${core.map(row=>mediaCard(row,{role:row.role,approved:true})).join('')}</div>${extra.length?`<h4 class="ca-reference-group-title">${h(text('optional',{count:extra.length}))}</h4><div class="ca-reference-grid ca-reference-grid--optional" style="--ca-approved-columns:${Math.max(1,Math.min(9,core.length||extra.length))}">${extra.map(row=>mediaCard(row,{role:row.role,approved:true,optional:true})).join('')}</div>`:''}</div></section>`:''}
      ${!character.archived&&!draft&&view!=='trash'?`<section class="ca-cover ca-own ca-angles-section"><header class="ca-section-heading"><h2>${h(text('ownAngles'))}</h2><span data-ca-angle-count></span></header><div class="ca-own-angles" data-ca-angles="${h(character.id)}"><p class="ca-hint">${h(text('ownAnglesLoading'))}</p></div></section>`:''}
      ${!character.archived&&!draft&&view!=='trash'?`<section class="ca-cover ca-own"><header class="ca-section-heading"><h2>${h(text('ownPlaces'))}</h2><a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(character.id)}">${h(text('ownEdit'))} ${icon('arrow-up-right')}</a></header><div class="ca-own-places">${character.places?.length?`<div class="ca-own-grid">${character.places.map(place=>`<figure><div class="ca-own-pictures">${place.pictures.map(row=>`<a href="#assets/images?asset=${encodeURIComponent(row.assetId)}"><img src="/api/gallery/images/${encodeURIComponent(row.assetId)}/thumbnail" alt="" loading="lazy"></a>`).join('')}</div><figcaption><strong>${h(place.name)}</strong>${place.note?`<span>${h(place.note)}</span>`:''}</figcaption></figure>`).join('')}</div>`:`<p class="ca-hint">${h(text('ownPlacesNone'))}</p>`}</div></section>`:''}
      <section class="ca-history"><header class="ca-section-heading"><h2>${h(text(draft?'candidateHistory':'history'))}</h2><span>${historyTotal}</span></header><p class="ca-hint">${h(text(draft?'candidateHistoryHelp':'historyHelp'))}</p><nav class="ca-history-filters" aria-label="${h(text('history'))}">${filters.map(([value,label])=>`<button type="button" data-ca-filter="${value}" aria-pressed="${historyFilter===value}">${h(label)} <small>${characterAssetHistoryRows(history,value,approved).length}</small></button>`).join('')}</nav><p class="ca-hint ca-target-feedback" data-ca-target-feedback role="status" hidden></p>
      ${history.length?`<div class="ca-history-grid">${characterAssetHistoryRows(history,historyFilter,approved).map(row=>mediaCard(row,{approved:approved.some(value=>value.assetId===row.assetId)})).join('')}</div>`:`<p class="ca-hint">${h(text('noHistory'))}</p>`}
      ${button(text('more'),'history-more',`data-ca-history-more${history.length>=historyTotal?' hidden':''}`)}</section></div><aside class="ca-inspector" data-ca-inspector></aside></div>`;
    syncFaceSimilarity();renderInspector();renderDetailError();markTarget();paintCover();void paintAngles(character.id);if(cover.characterId!==character.id){cover={characterId:character.id,data:null,theme:cover.theme||'normal',words:'',busy:false,error:''};void loadCover();}
  }
  // Display pictures (made by the canvas cover maker): what shows who this character is in the list and at the top here.
  // They are never used to make anything; the face close-up shows until one is chosen.
  // The name, changed in place: the Character owner keeps it, and every canvas card of this character shows it from then on.
  let renaming=false,renameError='';
  async function rename(name){const id=characterId,called=name.replace(/[\r\n]+/g,' ').trim();if(!called||!id)return;
    try{const response=await fetcher('/api/mcp-characters/characters/'+encodeURIComponent(id)+'/update',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({name:called})});
      const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data?.error?.message||text('renameFailed'));renaming=false;renameError='';}
    catch(error){renameError=error.message;}contentKey='';renderDetail();void loadList();void loadDetail(id,{quiet:true});}
  let cover={characterId:'',data:null,theme:'normal',words:'',busy:false,error:''},coverTimer=null;
  const coverText=key=>t('characterAssets.cover.'+key);
  async function coverCall(method,body){const id=cover.characterId,response=await fetcher(method==='GET'?'/api/canvas/covers?characterId='+encodeURIComponent(id):'/api/canvas/covers',{method,headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(method==='GET'?{}:{body:JSON.stringify({characterId:id,...body})})});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data?.error?.message||coverText('failed'));return data;}
  async function loadCover({quiet=false}={}){const id=cover.characterId;if(!id)return;clearTimeout(coverTimer);
    try{const data=await coverCall('GET');if(cover.characterId!==id)return;const before=cover.data,was=before?.making?.status;cover.data=data;if(!quiet)cover.error='';
      if(data.making?.status==='running')coverTimer=setTimeout(()=>void loadCover({quiet:true}),4000);
      // Once new pictures are in, or another one is shown, the list and the top of this page show it too.
      else if(before&&(was==='running'||before.coverId!==data.coverId)){contentKey='';void loadList();void loadDetail(id,{quiet:true});}}
    catch(error){if(cover.characterId===id)cover.error=error.message;}paintCover();}
  async function coverAction(body){if(cover.busy)return;cover.busy=true;cover.error='';paintCover();try{cover.data=await coverCall('POST',body);}catch(error){cover.error=error.message;}cover.busy=false;paintCover();void loadCover({quiet:true});}
  function paintCover(){const holder=el('[data-ca-cover]');if(!holder)return;const data=cover.data,making=data?.making,running=making?.status==='running',list=[...(data?.covers||[])].reverse();
    const themes=['normal','fun','sensual'].map(value=>`<button type="button" class="ca-cover-theme" data-ca-action="cover-theme" data-value="${value}" aria-pressed="${cover.theme===value}">${h(coverText('theme_'+value))}</button>`).join('');
    const status=running?`<p class="ca-hint ca-cover-status"><span class="ca-cover-spin"></span>${h(coverText('making').replace('{count}',String(making.made)))}</p>`:making?.status==='failed'&&making.error?`<p class="ca-hint is-bad">${h(making.error)}</p>`:making?.error?`<p class="ca-hint">${h(making.error)}</p>`:'';
    holder.innerHTML=`<header class="ca-section-heading"><h2>${h(coverText('title'))}</h2>${data?.coverId?button(coverText('useDefault'),'cover-default',cover.busy?'disabled':''):''}</header><p class="ca-hint">${h(coverText(data&&!data.ready?'needFace':'help'))}</p>
      ${data?.ready?`<div class="ca-cover-form"><div class="ca-cover-themes" role="group" aria-label="${h(coverText('themeLabel'))}">${themes}</div><input class="ca-cover-words" data-ca-cover-words maxlength="400" placeholder="${h(coverText('wordsPlaceholder'))}" value="${h(cover.words)}"${running?' disabled':''}>${running?button(coverText('stop'),'cover-stop'):button(coverText('make'),'cover-make',cover.busy?'disabled':'')}</div>`:''}
      ${status}${cover.error?`<p class="ca-hint is-bad">${h(cover.error)}</p>`:''}
      ${list.length?`<div class="ca-cover-grid">${list.map(row=>{const on=row.assetId===data.coverId;return `<figure class="ca-cover-item${on?' is-on':''}"><button type="button" class="ca-cover-image" data-ca-details="${h(row.assetId)}"><img src="/api/gallery/images/${encodeURIComponent(row.assetId)}/thumbnail" alt="" loading="lazy"></button><figcaption>${row.theme?`<span>${h(coverText('theme_'+row.theme))}</span>`:''}${on?`<b>${h(coverText('current'))}</b>`:`<button type="button" class="button" data-ca-action="cover-use" data-value="${h(row.assetId)}"${cover.busy?' disabled':''}>${h(coverText('use'))}</button>`}</figcaption></figure>`;}).join('')}</div>`:''}`;}

  function renderInspector(){
    const holder=el('[data-ca-inspector]');if(!holder)return;
    const row=mediaById.get(focusAssetId);holder.dataset.collapsed=String(!row);el('.ca-detail-layout')?.setAttribute('data-inspector-open',String(Boolean(row)));
    if(!row){holder.innerHTML=`<span class="ca-inspector-rail-label">${h(text('details'))}</span>`;return;}
    const approved=(payload.approved||[]).find(value=>value.assetId===row.assetId),current=(payload.approved||[]).find(value=>value.assetId!==row.assetId&&(row.roles||[]).includes(value.role));
    const title=(row.roles||[]).map(roleText).join(' · ')||text('baseline'),details=inspectorDetails.get(row.assetId),metadata=details?.originalMetadata||details?.metadata||{};
    const prompt=typeof metadata.positive==='string'?metadata.positive:'',negative=typeof metadata.negative==='string'?metadata.negative:'';
    const facts=entries=>entries.filter(([,value])=>['string','number','boolean'].includes(typeof value)&&String(value)!=='').map(([label,value])=>`<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('');
    const parameters=(Array.isArray(metadata.parameters)?metadata.parameters:[]).filter(value=>value&&typeof value.label==='string'&&['string','number','boolean'].includes(typeof value.value));
    const local=details?.annotation||{},localChannels=['positive','negative'].filter(key=>Object.hasOwn(local,key)&&typeof details?.metadata?.[key]==='string');
    holder.innerHTML=`<header><h3>${h(text('selectedImage'))}</h3>${button(text('closeInspector'),'close-inspector')}</header><div class="ca-inspector-scroll"><div class="ca-inspector-image">${image(row,{large:true,alt:title})}<span class="ca-inspector-status${approved?' is-approved':''}">${h(text(approved?'current':'review'))}</span></div><h3>${h(title)}</h3><p class="ca-hint">${h(dateText(row.createdAt))}${row.width&&row.height?' · '+row.width+' × '+row.height:''}${row.format?' · '+h(row.format.toUpperCase()):''}</p><section class="ca-face-comparison" data-ca-face-panel data-face-asset="${h(row.assetId)}">${facePanelView(row)}</section><dl class="ca-inspector-facts"><div><dt>${h(text('referenceStatus'))}</dt><dd>${h(text(approved?'current':'review'))}</dd></div><div><dt>${h(text('source'))}</dt><dd>${h(text(row.provenance==='inherited'?'inheritedAsset':row.generated===true?'generatedAsset':row.generated===false?'existingAsset':'source'))}</dd></div>${current?`<div><dt>${h(text('current'))}</dt><dd><button type="button" data-ca-select="${h(current.assetId)}">${h(roleText(current.role))} ${icon('chevron-right')}</button></dd></div>`:''}</dl><section class="ca-inspector-generation"><div class="ca-section-heading"><h4>${h(text('prompt'))}</h4></div><p class="ca-inspector-prompt">${h(prompt||text(inspectorBusy?'loading':'noPrompt'))}</p>${negative?`<h4>${h(text('negative'))}</h4><p class="ca-inspector-prompt">${h(negative)}</p>`:''}${parameters.length?`<h4>${h(text('settings'))}</h4><dl class="ca-inspector-parameters">${facts(parameters.map(value=>[value.label,value.value]))}</dl>`:''}</section>${localChannels.length?`<section class="ca-inspector-local"><h4>${h(text('localNotes'))}</h4>${localChannels.map(key=>`<p class="ca-inspector-prompt">${h(details.metadata[key])}</p>`).join('')}</section>`:''}${typeof local.notes==='string'&&local.notes?`<section><h4>${h(text('notes'))}</h4><p class="ca-inspector-prompt">${h(local.notes)}</p></section>`:''}<details class="ca-inspector-file"><summary>${h(text('fileInformation'))}</summary><dl>${facts([[text('filename'),details?.file||row.file],[text('format'),details?.format||row.format],[text('filePath'),details?.path],[text('sourceFolder'),details?.sourceName]])}</dl></details></div><footer>${previewButton(row)}${detailLink(row)}${view!=='trash'?`<a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(characterId)}">${h(text('openComposer'))}</a>`:''}<p>${h(text('approvalHelp'))}</p></footer>`;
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
  function hydrateOverview(){
    if(!root||characterId)return;
    const key=JSON.stringify([view,items.map(overviewCacheKey)]);if(key===overviewKey)return;overviewKey=key;
    overviewRead?.abort();const controller=overviewRead=new AbortController(),epoch=++overviewEpoch,ownView=view;
    const pending=items.filter(row=>!overviewDetails.has(overviewCacheKey(row)));let cursor=0;
    const worker=async()=>{while(root&&!controller.signal.aborted&&epoch===overviewEpoch&&cursor<pending.length){
      const row=pending[cursor++],cacheKey=overviewCacheKey(row);
      try{const data=await get('/api/character-assets/'+encodeURIComponent(row.id)+'?'+new URLSearchParams({offset:'0',limit:'1',view:ownView}),controller);
        if(!root||controller.signal.aborted||epoch!==overviewEpoch||view!==ownView||data.character?.id!==row.id||!Array.isArray(data.approved))continue;
        const approved=data.approved.filter(value=>safeId(value.assetId)&&[...coreRoles,...CHARACTER_EXPRESSION_REFERENCE_ROLES,...CHARACTER_BODY_REFERENCE_ROLES].includes(value.role));
        overviewDetails.set(cacheKey,{approved,coreCount:new Set(approved.filter(value=>coreRoles.includes(value.role)).map(value=>value.role)).size});
        while(overviewDetails.size>160)overviewDetails.delete(overviewDetails.keys().next().value);
        renderList();
      }catch{if(!controller.signal.aborted&&epoch===overviewEpoch)overviewKey='';}
    }};
    void Promise.allSettled([worker(),worker()]);
  }
  async function loadList({append=false,quiet=false}={}) {
    if(!root||quiet&&listBusy)return;
    listRead?.abort();const controller=listRead=new AbortController(),epoch=++listEpoch;
    listBusy=true;listError=false;if(!quiet)renderList();
    try{const data=await get('/api/character-assets?'+new URLSearchParams({offset:String(append?items.length:0),limit:String(quiet?Math.min(120,Math.max(40,items.length)):40),q:query,view}),controller);
      if(!root||epoch!==listEpoch)return;
      const rows=(data.items||[]).filter(row=>safeId(row.id));
      items=[...new Map([...(append?items:[]),...rows].map(row=>[row.id,row])).values()];
      total=Number(data.total)||0;listRevision=String(data.revision??'');
    }catch{if(root&&epoch===listEpoch&&!controller.signal.aborted)listError=true;}
    finally{if(root&&epoch===listEpoch){listBusy=false;renderList();hydrateOverview();}}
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
    preview.close();detailRead?.abort();overviewRead?.abort();overviewEpoch++;overviewKey='';detailEpoch++;detailBusy=false;characterId=id;focusAssetId=nextAsset;targetScrollPending=Boolean(nextAsset);view=nextView;contentKey='';restoreError=false;
    if(!sameCharacter){faceSimilarity.stop();payload=null;history=[];}
    if(changedView){clearTimeout(searchTimer);listRead?.abort();listEpoch++;listBusy=false;items=[];total=0;query='';statusFilter='all';el('[data-ca-search]').value='';}
    if(write){const params=new URLSearchParams();if(id)params.set('character',id);if(nextAsset)params.set('asset',nextAsset);if(view==='trash')params.set('view','trash');const hash='#assets/characters'+(params.size?'?'+params:'');if(hash!==win.location.hash)win.history.pushState(win.history.state,'',hash);}
    renderList();
    if(changedView)void loadList();
    if(id){if(sameCharacter)renderDetail();void loadDetail(id,{quiet:Boolean(sameCharacter)});}else{renderOverview();hydrateOverview();}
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
    items=[];total=0;query='';characterId='';focusAssetId='';targetScrollPending=false;payload=null;listKey=contentKey='';view=readRoute().view;restoreError=false;statusFilter='all';listSort='recent';overviewKey='';listRevision='';overviewDetails.clear();
    root.innerHTML=`<section class="character-assets"><header class="ca-heading studio-heading"><div><span class="studio-kicker">${h(text('kicker'))}</span><h1>${h(text('title'))}</h1></div><p>${h(text('description'))}</p></header>
      <div class="ca-catalog-controls" data-ca-catalog-controls><div class="ca-library-top"><nav class="ca-library-tabs" data-ca-status-tabs aria-label="${h(text('statusFilter'))}">${['all','ready','working','draft'].map(value=>`<button type="button" data-ca-status-filter="${value}" aria-pressed="${value==='all'}">${h(text('status.'+value))} <small>0</small></button>`).join('')}</nav><div class="ca-library-actions"><button type="button" class="button" data-ca-action="refresh" data-ca-list-refresh>${h(text('refresh'))}</button><button type="button" class="button" data-ca-action="trash" data-ca-trash aria-pressed="false">${h(text('trash'))}</button><a class="button" href="#composer/character-studio">${h(text('createCharacter'))}</a></div></div><div class="ca-library-searchbar"><label class="ca-search"><span class="sr-only">${h(text('search'))}</span><input type="search" data-ca-search maxlength="200" placeholder="${h(text('search'))}"></label><label class="ca-sort"><span class="sr-only">${h(text('sort'))}</span><select data-ca-sort aria-label="${h(text('sort'))}"><option value="recent">${h(text('sortRecent'))}</option><option value="name">${h(text('sortName'))}</option></select></label><span class="ca-list-scope" data-ca-status-scope></span></div><div data-ca-list-feedback class="ca-feedback"></div></div>
      <div class="ca-layout"><main class="ca-content" data-ca-content></main></div><footer class="ca-overview-footer" data-ca-overview-footer><span data-ca-count class="ca-hint"></span>${button(text('more'),'list-more','data-ca-list-more hidden')}</footer>
      <dialog class="ca-restore-dialog" data-ca-restore-dialog aria-labelledby="ca-restore-title"><h2 id="ca-restore-title">${h(text('restoreTitle'))}</h2><p>${h(text('restoreHelp'))}</p><div>${button(text('cancel'),'cancel-restore')}${button(text('restore'),'confirm-restore')}</div></dialog></section>`;
    root.addEventListener('click',event=>{
      const target=event.target.closest('[data-ca-character],[data-ca-preview],[data-ca-details],[data-ca-action],[data-ca-select],[data-ca-filter],[data-ca-status-filter]');if(!target)return;
      if(target.hasAttribute('data-ca-status-filter')){statusFilter=target.dataset.caStatusFilter;renderList();return;}
      if(target.hasAttribute('data-ca-select')){void selectImage(target.dataset.caSelect);return;}
      if(target.hasAttribute('data-ca-filter')){historyFilter=target.dataset.caFilter;contentKey='';renderDetail();return;}
      if(target.hasAttribute('data-ca-character')){select(target.dataset.caCharacter);return;}
      if(target.hasAttribute('data-ca-details')){if(typeof openMedia==='function'){event.preventDefault();openMedia(target.dataset.caDetails,{mediaType:'image',origin:target.closest('.ca-media-card,.ca-character-heading')||target});}return;}
      if(target.hasAttribute('data-ca-preview')){const row=mediaById.get(target.dataset.caPreview);if(row)preview.open({...row,mediaType:'image',title:(row.roles||[]).map(roleText).join(' · ')||text('baseline')},{origin:target});return;}
      const action=target.dataset.caAction;
      if(action==='face-refresh')void faceSimilarity.refresh();
      else if(action==='face-prepare')void faceSimilarity.prepare();
      else if(action==='all')select('');
      else if(action==='close-inspector'){inspectorRead?.abort();inspectorBusy=false;focusAssetId='';renderInspector();root.querySelectorAll('.ca-media-card.is-targeted').forEach(card=>card.classList.remove('is-targeted'));}
      else if(action==='trash')select('',{nextView:view==='trash'?'active':'trash'});
      else if(action==='restore'&&payload?.character.canRestore&&!restoring)askLifecycle('restore');
      else if(action==='trash-character'&&payload&&view==='active'&&!restoring)askLifecycle('trash');
      else if(action==='permanent-delete')void deletePermanently();
      else if(action==='confirm-restore')void restore();
      else if(action==='cancel-restore'){restoreRequest=null;el('[data-ca-restore-dialog]').close();}
      else if(action==='refresh'){void loadList();if(characterId)void loadDetail(characterId,{quiet:true});}
      else if(action==='list-more')void loadList({append:true});
      else if(action==='rename'){renaming=true;renameError='';renderDetail();const input=el('[data-ca-rename-input]');input?.focus();input?.select();}
      else if(action==='rename-cancel'){renaming=false;renameError='';renderDetail();}
      else if(action==='cover-theme'){cover.theme=target.dataset.value;paintCover();}
      // An angle set aside is not used for pictures; the nearest one still in use is taken instead.
      else if(action==='angle-use'&&characterId){const id=characterId,on=target.getAttribute('aria-pressed')==='true';target.disabled=true;
        fetch('/api/canvas/angles/'+encodeURIComponent(id)+'/use',{method:'POST',headers:{'Content-Type':'application/json','x-awiw-request':'1'},body:JSON.stringify({target:Number(target.dataset.value),use:!on})}).catch(()=>{}).finally(()=>{if(characterId===id)void paintAngles(id);});}
      else if(action==='cover-make'){cover.words=el('[data-ca-cover-words]')?.value||'';void coverAction({theme:cover.theme,words:cover.words});}
      else if(action==='cover-stop')void coverAction({stop:true});
      else if(action==='cover-use')void coverAction({use:target.dataset.value});
      else if(action==='cover-default')void coverAction({use:''});
      else if(action==='retry-detail')void loadDetail(characterId);
      else if(action==='history-more'){target.disabled=true;void loadDetail(characterId,{append:true});}
    },{signal});
    root.addEventListener('submit',event=>{if(!event.target.matches('[data-ca-rename]'))return;event.preventDefault();void rename(el('[data-ca-rename-input]')?.value||'');},{signal});
    root.addEventListener('keydown',event=>{if(event.key==='Escape'&&event.target.matches('[data-ca-rename-input]')){renaming=false;renameError='';renderDetail();}},{signal});
    root.addEventListener('input',event=>{if(!event.target.matches('[data-ca-search]'))return;query=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadList(),250);},{signal});
    root.addEventListener('change',event=>{if(event.target.matches('[data-ca-sort]')){listSort=event.target.value;renderOverview();}},{signal});
    const onRoute=()=>{if(win.location.hash.split('?')[0]==='#assets/characters'){const route=readRoute();select(route.id,{write:false,nextView:route.view,asset:route.asset});}};
    win.addEventListener('hashchange',onRoute,{signal});win.addEventListener('popstate',onRoute,{signal});
    root.addEventListener('error',event=>{
      if(event.target.tagName!=='IMG'||!event.target.closest('.ca-character-image,.ca-image,.ca-baseline'))return;
      const fallback=root.ownerDocument.createElement('span');fallback.className='ca-missing';fallback.textContent=text('missing');event.target.replaceWith(fallback);
    },{capture:true,signal});
    const {id,asset}=readRoute();void loadList();if(id)select(id,{write:false,asset});schedule();
  }
  function unmount(){faceSimilarity.stop();clearTimeout(timer);clearTimeout(searchTimer);listRead?.abort();detailRead?.abort();inspectorRead?.abort();overviewRead?.abort();overviewEpoch++;listEpoch++;detailEpoch++;preview.close();permanentDeletion.unmount();events?.abort();root=win=events=null;payload=null;mediaById.clear();overviewDetails.clear();listBusy=detailBusy=false;restoreRequest=null;}
  return {mount,unmount};
}
