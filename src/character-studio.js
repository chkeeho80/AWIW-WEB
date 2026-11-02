import { t } from './i18n.js';
import './locales/character-studio.js';
import { renderComposerWorkbar } from './composer-workbar.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { APPEARANCE_GROUPS, CHARACTER_RECIPE_IDS, CHARACTER_REFERENCE_ROLES, CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, CHARACTER_LEGACY_REFERENCE_ROLES, CHARACTER_REFERENCE_HISTORY_LIMIT, createCharacterDraft, createCharacterStudioStore, buildCandidatePrompt } from './character-studio-state.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterStudioSync } from './character-studio-sync.js';
import { normalizeCharacterGeneration, characterReferencePrompt, characterCandidatePrompt } from './character-studio-state.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const terminal = job => ['complete','failed','canceled'].includes(job.status);
const imageUrl = row => row?.assetId ? '/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file' : '';
const skinColors = {fair:'#f4d9c6',light:'#e6bc99',medium:'#c89573',tan:'#ac7854',brown:'#87583d',deep:'#533728'};

/** A character owns its selected identity and references; generation stays with existing Image owners. */
export function createCharacterStudio({icon=()=>'',toast=()=>{},navigate=()=>{},openMedia=()=>{},openVideo,openInfluencer,fetcher=(...args)=>fetch(...args),storage,pollMs=2200,readOnly=globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content==='read-only'}={}) {
  const tr = (key,values) => t('characterStudio.'+key,values);
  const api = createCharacterStudioApi({fetcher}), store = createCharacterStudioStore({storage});
  let collection, storageError='', initialLoadFailed=false, host, events, timer, polling=false, loading=false, loadEpoch=0;
  let environments=[], catalog=null, editCatalog=null, connectionError='', selectedAsset='', activeGroup='identity', view='candidates',sourceTarget='',sourceSelection=0;
  let sharedReady=readOnly,sharedStatus={phase:'loading'},saveTimer=null,dirty=false,editVersion=0,generationRole='',loraTarget='candidate';
  try { collection=store.load(); } catch(error) { collection={items:[],activeId:''}; storageError=error.message; initialLoadFailed=true; }
  const current = () => collection.items.find(item=>item.id===collection.activeId);
  if(!current()) { const draft=createCharacterDraft();collection.items.push(draft);collection.activeId=draft.id; }
  const busy = () => !sharedReady||collection.items.some(item=>item.jobs.some(job=>!terminal(job)));
  const pending = () => collection.items.flatMap(draft=>draft.jobs.filter(job=>!terminal(job)).map(job=>({draft,job})));
  const canonical = () => current()?.candidates.find(row=>row.assetId===current().canonicalId);
  const recipe = () => catalog?.recipes?.find(row=>row.id===current()?.candidateRecipeId);
  const visible = () => host?.isConnected;
  const button = (action,label,{disabled=false,primary=false,attributes='',iconName=''}={}) => `<button type="button" class="button${primary?' primary':''}" data-cs-action="${action}" ${attributes}${disabled?' disabled':''}>${iconName?icon(iconName):''}<span>${esc(label)}</span></button>`;
  const named = draft => draft.name||tr('untitled');
  const sync=createCharacterStudioSync({api,localStore:store,storage,
    onState:state=>{collection=state;if(!current()){const draft=createCharacterDraft();collection.items.push(draft);collection.activeId=draft.id;}selectedAsset=current().canonicalId||'';initialLoadFailed=false;storageError='';dirty=false;},
    onStatus:status=>{sharedStatus=status;if(['conflict','error'].includes(status.phase))storageError=status.message||tr('sharedSaveError');else if(status.phase==='saved')storageError='';paintStatus();},
    onError:error=>{storageError=error.message;paintStatus();}});
  const generation=(target='candidate')=>target==='candidate'?current().generation:current().referenceGeneration[target];
  const loraPicker=createComposerLoraPicker({icon,fetcher,escapeHtml:esc,getSelectedNames:()=>generation(loraTarget)?.loras.map(row=>row.name)||[],onAdd:row=>{
    if(busy()||!visible())return;const settings=generation(loraTarget);
    if(!settings||settings.loras.some(item=>item.name===row.name))return;
    const next=normalizeCharacterGeneration({...settings,loras:[...settings.loras,{name:row.name,strengthModel:row.strengthModel,strengthClip:row.strengthClip}]});
    Object.assign(settings,next);void persist();paintLoras(loraTarget);
  }});
  const sourcePicker=createImageEditSourcePicker({icon,fetcher,assetsOnly:true,getMessage:key=>({choose:tr(sourceTarget?'useReferenceAsset':'addCandidate'),assetsDescription:sourceTarget?tr('chooseReferenceHelp',{view:tr('role_'+sourceTarget)}):tr('chooseImageHelp')}[key]),onChoose:async value=>{
    const role=sourceTarget;
    if(busy()||(role?!current().canonicalId:Boolean(current().canonicalId)))return false;
    if(role&&!CHARACTER_REFERENCE_ROLES.includes(role))return false;
    const draft=current(),draftId=draft.id,anchor=draft.canonicalId,selection=sourceSelection,epoch=loadEpoch,dialog=host?.querySelector('.ies-dialog');
    const response=await fetcher('/api/gallery/images/'+encodeURIComponent(value.assetId),{signal:events?.signal});
    const asset=await response.json();if(!response.ok)throw new Error(asset.error?.message||tr('assetError'));
    if(asset.mediaType!=='image')throw new Error(tr('assetError'));
    if(!visible()||!dialog?.isConnected||!dialog.open||epoch!==loadEpoch||selection!==sourceSelection||sourceTarget!==role||current()?.id!==draftId||draft.canonicalId!==anchor||busy())return false;
    const row={assetId:value.assetId,sourceId:asset.sourceId||'',name:value.name||'',width:asset.width||0,height:asset.height||0,origin:'assets'};
    if(role){replaceReference(draft,role,row);persist();paint();return true;}
    if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);
    selectedAsset=row.assetId;persist();paint();return true;
  }});

  function assertReferenceRoom(draft,role){
    const previous=draft.references[role],history=draft.referenceHistory[role]||[];
    if(previous&&!history.some(row=>row.assetId===previous.assetId)&&history.length>=CHARACTER_REFERENCE_HISTORY_LIMIT)throw new Error(tr('historyLimit'));
  }
  function replaceReference(draft,role,row){
    const previous=draft.references[role];
    if(previous?.assetId===row.assetId)return;
    assertReferenceRoom(draft,role);
    if(previous&&!draft.referenceHistory[role].some(row=>row.assetId===previous.assetId))draft.referenceHistory[role].push({...previous});
    draft.references[role]={...row,canonicalId:draft.canonicalId,approved:false};
  }

  function persist({immediate=false}={}) {
    if(current())current().updatedAt=new Date().toISOString();
    const version=++editVersion;dirty=true;clearTimeout(saveTimer);
    if(readOnly){try{if(initialLoadFailed)throw new Error(storageError);store.save(collection);storageError='';dirty=false;return Promise.resolve(true);}catch(error){storageError=error.message;paintStatus();return Promise.resolve(false);}}
    if(!sharedReady){paintStatus();return Promise.resolve(false);}
    try{sync.stage(structuredClone(collection));}catch(error){storageError=error.message;paintStatus();return Promise.resolve(false);}
    const save=async()=>{try{await sync.save(structuredClone(collection));if(version===editVersion)dirty=false;storageError='';paintStatus();return true;}catch(error){storageError=error.message;paintStatus();return false;}};
    paintStatus();if(immediate)return save();saveTimer=setTimeout(()=>void save(),240);return Promise.resolve(true);
  }
  function statusText() {
    if(storageError)return tr('saveError')+' '+storageError;
    if(readOnly)return tr('previewReadOnly');
    if(!sharedReady)return tr('sharedLoading');
    if(dirty||sharedStatus.phase==='saving')return tr('sharedSaving');
    const active=pending()[0];if(active)return tr('job_'+active.job.status)||active.job.status;
    return tr('sharedSaved')+(sharedStatus.cacheWarning?' · '+tr('cacheWarning'):'');
  }
  function paintStatus() {
    if(!visible())return;
    for(const target of host.querySelectorAll('[data-cs-status]'))target.textContent=statusText();
    host.querySelector('.cs-status-dot')?.classList.toggle('is-error',Boolean(storageError));
    const recovery=host.querySelector('[data-cs-sync-recovery]');if(recovery)recovery.hidden=!['conflict','error'].includes(sharedStatus.phase);
  }
  function optionLabel(field,value) { return t('characterStudio.option.'+field+'.'+value); }
  function loraRows(target){
    return generation(target).loras.map((row,index)=>'<div class="cs-lora-row"><strong title="'+esc(row.name)+'">'+esc(row.name.replaceAll('\\','/').split('/').at(-1))+'</strong><label>'+esc(tr('loraModelWeight'))+'<input type="number" min="-20" max="20" step="0.05" data-cs-lora-weight="strengthModel" data-target="'+target+'" data-index="'+index+'" value="'+row.strengthModel+'"'+(busy()?' disabled':'')+'></label><label>'+esc(tr('loraClipWeight'))+'<input type="number" min="-20" max="20" step="0.05" data-cs-lora-weight="strengthClip" data-target="'+target+'" data-index="'+index+'" value="'+row.strengthClip+'"'+(busy()?' disabled':'')+'></label>'+button('remove-lora',tr('removeLora'),{attributes:'data-target="'+target+'" data-index="'+index+'"',disabled:busy(),iconName:'x'})+'</div>').join('');
  }
  function loraFields(target){
    const rows=generation(target).loras;
    return '<section class="cs-loras"><header><strong>LoRA <span data-cs-lora-count="'+target+'">'+rows.length+'</span></strong>'+button('add-lora',tr('addLora'),{attributes:'data-target="'+target+'"',disabled:busy()||!current().environmentId||target==='candidate'&&Boolean(current().canonicalId),iconName:'plus'})+'</header><fieldset class="cs-lora-selection"'+(target==='candidate'&&current().canonicalId?' disabled':'')+'><div data-cs-loras="'+target+'">'+loraRows(target)+'</div></fieldset><p>'+esc(tr(target==='candidate'?'candidateLoraHelp':'referenceLoraHelp'))+'</p></section>';
  }
  function paintLoras(target){const list=host?.querySelector('[data-cs-loras="'+target+'"]');if(list)list.innerHTML=loraRows(target);const count=host?.querySelector('[data-cs-lora-count="'+target+'"]');if(count)count.textContent=String(generation(target).loras.length);}
  function sizeFields(target){
    const settings=generation(target),locked=busy()||target==='candidate'&&Boolean(current().canonicalId),value=settings.width+'x'+settings.height;
    const presets=['1024x1536','1536x1024','1024x1024','768x1152','576x1024'];
    return '<div class="cs-output-size"><label class="field"><span>'+esc(tr('outputResolution'))+'</span><select data-cs-size-preset data-target="'+target+'"'+(locked?' disabled':'')+'>'+presets.map(size=>'<option value="'+size+'"'+(value===size?' selected':'')+'>'+size.replace('x',' × ')+'</option>').join('')+'<option value="custom"'+(!presets.includes(value)?' selected':'')+'>'+esc(tr('customSize'))+'</option></select></label><div class="cs-size-pair">'+['width','height'].map(key=>'<label class="field"><span>'+esc(tr(key))+'</span><input type="number" min="512" max="2048" step="64" data-cs-size="'+key+'" data-target="'+target+'" value="'+settings[key]+'"'+(locked?' disabled':'')+'></label>').join('')+'</div><small>'+esc(tr('resolutionHelp'))+'</small></div>';
  }
  function openReferenceSettings(role){
    if(busy()||!current().canonicalId||!CHARACTER_REFERENCE_ROLES.includes(role))return;
    generationRole=role;const draft=current(),dialog=host.querySelector('[data-cs-generation-dialog]');
    dialog.innerHTML='<header><div><h2>'+esc(tr('referenceSettingsTitle',{view:tr('role_'+role)}))+'</h2><p>'+esc(tr('referenceEngineHelp'))+'</p></div>'+button('close-generation',tr('close'),{iconName:'x'})+'</header><div class="cs-reference-generation-body"><div class="cs-reference-generation-prompt"><label class="field"><span>'+esc(tr('editablePrompt'))+'</span><textarea rows="12" maxlength="8000" data-cs-reference-prompt="'+role+'">'+esc(characterReferencePrompt(draft,role,{sourceOnly:canonical()?.origin==='assets'}))+'</textarea></label>'+button('reset-reference-prompt',tr('resetViewPrompt'),{attributes:'data-role="'+role+'"',iconName:'rotate-ccw'})+'<p>'+esc(tr('promptEditHelp'))+'</p></div><div><strong class="cs-reference-engine">'+esc(tr('referenceEngine'))+'</strong>'+sizeFields(role)+loraFields(role)+'</div></div><footer><p>'+esc(tr('reviewHelp'))+'</p>'+button('reference-generate',tr('generateViewNow'),{attributes:'data-role="'+role+'"',primary:true,disabled:readOnly||!editCatalog?.editing?.flux3ReferenceEdit?.available,iconName:'sparkles'})+'</footer>';
    dialog.showModal();
  }
  function fieldView(field) {
    const draft=current(), value=draft.appearance[field.key], label=t(field.labelKey);
    const chips=['gender','bodyType','faceShape','eyes','style','skinTone'].includes(field.key);
    if(chips)return `<fieldset class="cs-choice-field"><legend>${esc(label)}</legend><div class="cs-options${field.key==='skinTone'?' cs-swatches':''}">${field.options.map(option=>`<button type="button" data-cs-field="${field.key}" data-value="${esc(option.value)}" aria-pressed="${value===option.value}"${draft.canonicalId||busy()?' disabled':''}${field.key==='skinTone'?` style="--cs-swatch:${skinColors[option.value]}"`:''}>${field.key==='skinTone'?'<span class="cs-swatch" aria-hidden="true"></span>':''}<span>${esc(t(option.labelKey))}</span></button>`).join('')}</div></fieldset>`;
    return `<label class="field"><span>${esc(label)}</span><select data-cs-input="${field.key}"${draft.canonicalId||busy()?' disabled':''}>${field.options.map(option=>`<option value="${esc(option.value)}"${value===option.value?' selected':''}>${esc(t(option.labelKey))}</option>`).join('')}</select></label>`;
  }
  function summary() {
    const a=current().appearance;
    return ['gender','age','heritage','bodyType','hairStyle'].map(key=>optionLabel(key,a[key])).join(' · ');
  }
  function setupView() {
    const draft=current(), locked=Boolean(draft.canonicalId);
    return `<header class="cs-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">CHARACTER DESIGN</span><h2>${esc(tr('appearanceTitle'))}</h2></div><span class="cs-local-label">${esc(tr('localLabel'))}</span></header>
      <div class="cs-form-scroll"><label class="field cs-name"><span>${esc(tr('name'))}</span><input data-cs-name maxlength="160" placeholder="${esc(tr('namePlaceholder'))}" value="${esc(draft.name)}"${busy()?' disabled':''}></label>
      ${locked?`<div class="cs-identity-note">${icon('check')}<div><strong>${esc(tr('identitySelected'))}</strong><p>${esc(tr('identityHelp'))}</p>${button('variant',tr('newVersion'),{disabled:busy(),iconName:'copy'})}</div></div>`:''}
      <nav class="cs-group-nav" aria-label="${esc(tr('appearanceGroups'))}">${APPEARANCE_GROUPS.map(group=>`<button type="button" data-cs-group="${group.key}" aria-pressed="${activeGroup===group.key}">${esc(t(group.labelKey))}</button>`).join('')}</nav>
      <div class="cs-group-fields">${APPEARANCE_GROUPS.find(group=>group.key===activeGroup).fields.map(fieldView).join('')}</div>
      <details class="cs-generation-settings"><summary>${esc(tr('generationSettings'))}</summary><label class="field"><span>${esc(tr('model'))}</span><select data-cs-recipe${busy()||locked?' disabled':''}>${CHARACTER_RECIPE_IDS.map(id=>{const r=catalog?.recipes?.find(row=>row.id===id);return `<option value="${id}"${id===draft.candidateRecipeId?' selected':''}${r&&!r.available?' disabled':''}>${esc(r?.name||tr('model_'+id))}${r&&!r.available?' · '+esc(tr('unavailable')):''}</option>`;}).join('')}</select></label>
      <label class="field"><span>${esc(tr('environment'))}</span><select data-cs-environment${busy()?' disabled':''}>${!environments.length?`<option value="">${esc(tr('noEnvironment'))}</option>`:''}${environments.map(row=>`<option value="${esc(row.id)}"${draft.environmentId===row.id?' selected':''}>${esc(row.name)}</option>`).join('')}</select></label><p>${esc(tr('formatHelp'))}</p>${sizeFields('candidate')}${loraFields('candidate')}${button('refresh',tr('refresh'),{disabled:loading||busy(),iconName:'refresh-cw'})}</details>
      <details class="cs-prompt"><summary>${esc(tr('prompt'))}</summary><label class="field"><span>${esc(tr('candidateEditablePrompt'))}</span><textarea rows="9" maxlength="8000" data-cs-candidate-prompt${busy()||locked?' disabled':''}>${esc(characterCandidatePrompt(draft))}</textarea></label><p>${esc(tr('candidatePromptHelp'))}</p>${button('reset-candidate-prompt',tr('resetViewPrompt'),{disabled:busy()||locked,iconName:'rotate-ccw'})}${button('copy-prompt',tr('copyPrompt'),{iconName:'copy'})}</details></div>
      <footer class="cs-setup-footer">${connectionError?`<p class="cs-error">${esc(connectionError)}</p>`:''}<p>${esc(locked?tr('lockedHelp'):tr('candidateHelp'))}</p>${button('generate',tr(loading?'loading':'generate'),{primary:true,iconName:'sparkles',disabled:readOnly||loading||busy()||locked||!recipe()?.available||!draft.environmentId})}${button('assets',tr('fromAssets'),{iconName:'folder-open',disabled:loading||busy()||locked})}</footer>`;
  }
  function selectedRow() {
    const draft=current();
    return draft.candidates.find(row=>row.assetId===selectedAsset)||canonical()||draft.candidates.at(-1);
  }
  function candidateView() {
    const draft=current(), row=selectedRow();
    return `<div class="cs-candidate-stage">${row?`<figure class="cs-portrait"><img src="${esc(imageUrl(row))}" alt="${esc(tr('candidateImage'))}"><figcaption><span>${esc(row.recipeName||row.name||tr('candidate'))}</span>${row.width?`<span>${esc(row.width)} × ${esc(row.height)}</span>`:''}</figcaption></figure>`:`<div class="cs-empty"><span class="cs-empty-icon" aria-hidden="true">${icon('image')}</span><h3>${esc(tr('emptyTitle'))}</h3><p>${esc(tr('emptyHelp'))}</p><div class="cs-empty-tags"><span>${esc(optionLabel('gender',draft.appearance.gender))}</span><span>${esc(optionLabel('age',draft.appearance.age))}</span><span>${esc(optionLabel('bodyType',draft.appearance.bodyType))}</span></div></div>`}</div>
      ${draft.candidates.length?`<div class="cs-candidate-strip" role="group" aria-label="${esc(tr('candidateList'))}">${draft.candidates.map((item,index)=>`<button type="button" data-cs-action="preview" data-id="${esc(item.assetId)}" aria-label="${esc(tr('candidateNumber',{number:index+1}))}" aria-pressed="${item.assetId===row?.assetId}"><img src="${esc(imageUrl(item))}" alt="" loading="lazy"><span>${esc(item.assetId===draft.canonicalId?tr('canonical'):String(index+1))}</span></button>`).join('')}</div><div class="cs-result-actions">${button('confirm',tr(row?.assetId===draft.canonicalId?'canonicalSelected':'confirmFace'),{primary:true,iconName:'check',disabled:busy()||Boolean(draft.canonicalId)||!row})}${button('open-asset',tr('openAsset'),{iconName:'arrow-up-right',disabled:!row})}</div>`:''}`;
  }
  function referenceCard(role,{legacy=false}={}) {
    const draft=current(),row=draft.references[role],history=draft.referenceHistory[role]||[],ready=Boolean(!readOnly&&editCatalog?.editing?.flux3ReferenceEdit?.available);
    const disabled=busy()||!draft.canonicalId,attributes='data-role="'+role+'"';
    return '<article class="cs-reference-card" data-reference-role="'+role+'"><header><strong>'+esc(tr('role_'+role))+'</strong><span class="cs-reference-state'+(row?.approved?' is-approved':'')+'">'+esc(tr(row?.approved?'approved':row?'needsReview':'notCreated'))+'</span></header><div class="cs-reference-image">'+(row?'<button type="button" class="cs-reference-open" data-cs-action="inspect-reference" data-role="'+role+'" aria-label="'+esc(tr('inspectView',{view:tr('role_'+role)}))+'"><img src="'+esc(imageUrl(row))+'" alt="'+esc(tr('role_'+role))+'"></button>':'<span aria-hidden="true">'+icon('image')+'</span>')+'</div><footer>'+
      (row?button(row.approved?'unapprove':'approve',tr(row.approved?'unapprove':'approve'),{attributes,disabled:busy(),iconName:row.approved?'x':'check'}):'')+
      button('reference-assets',tr(row?'replaceImage':'chooseReferenceAsset'),{attributes,disabled,iconName:'folder-open'})+
      (!legacy?button('reference',tr(row?'regenerate':'createView'),{attributes,disabled:disabled||!ready,iconName:row?'refresh-cw':'sparkles'}):'')+
      (!legacy?button('reference-settings',tr('viewSettings'),{attributes,disabled,iconName:'settings-2'})+'<small class="cs-reference-settings-summary">'+esc(tr('referenceEngine'))+' · '+generation(role).width+' × '+generation(role).height+' · LoRA '+generation(role).loras.length+'</small>':'')+
      (history.length?button('reference-history',tr('previousImages',{count:history.length}),{attributes,disabled:busy(),iconName:'history'}):'')+
      (role==='front'&&row?.assetId===draft.canonicalId?'<small>'+esc(tr('canonicalHelp'))+'</small>':'')+'</footer></article>';
  }
  function referenceView() {
    const draft=current(),ready=Boolean(!readOnly&&editCatalog?.editing?.flux3ReferenceEdit?.available);
    const approved=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]?.approved).length;
    const oldRoles=CHARACTER_LEGACY_REFERENCE_ROLES.filter(role=>draft.references[role]||draft.referenceHistory[role]?.length);
    return '<div class="cs-reference-intro"><h3>'+esc(tr('referenceTitle'))+'</h3><p>'+esc(tr('referencePackHelp'))+'</p><p class="cs-reference-engine">'+esc(tr('referenceEngine'))+' · '+esc(tr('referenceEngineHelp'))+'</p><span class="cs-reference-progress">'+esc(tr('baseReferenceCount',{count:approved}))+'</span></div>'+
      '<div class="cs-reference-grid">'+CHARACTER_BASE_REFERENCE_ROLES.map(role=>referenceCard(role)).join('')+'</div>'+
      '<details class="cs-reference-section cs-body-references"><summary>'+esc(tr('bodyReferencesTitle'))+'</summary><p>'+esc(tr('bodyReferencesHelp'))+'</p><div class="cs-reference-grid">'+CHARACTER_BODY_REFERENCE_ROLES.map(role=>referenceCard(role)).join('')+'</div></details>'+
      (oldRoles.length?'<details class="cs-reference-section cs-legacy-references"><summary>'+esc(tr('legacyReferencesTitle'))+'</summary><p>'+esc(tr('legacyReferencesHelp'))+'</p><div class="cs-reference-grid">'+oldRoles.map(role=>referenceCard(role,{legacy:true})).join('')+'</div></details>':'')+
      (!ready?'<p class="cs-muted">'+esc(tr(readOnly?'previewReadOnly':'referenceUnavailable'))+'</p>':'')+
      '<div class="cs-reference-footer"><p>'+esc(tr('reviewHelp'))+'</p>'+button('export',tr('exportCharacter'),{iconName:'download'})+
      ((openInfluencer||openVideo)?button('video',tr(openInfluencer?'startInfluencer':'startVideo'),{iconName:'video',disabled:(readOnly&&!openInfluencer)||busy()||Boolean(storageError)||!canonical()}):'')+'</div>';
  }
  function resultView() {
    return `<header class="cs-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">IDENTITY & REFERENCES</span><h2>${esc(tr(view==='references'?'referenceSet':'faceCandidates'))}</h2></div><div class="cs-view-tabs" role="group" aria-label="${esc(tr('view'))}"><button data-cs-view="candidates" aria-pressed="${view==='candidates'}">${esc(tr('candidates'))}</button><button data-cs-view="references" aria-pressed="${view==='references'}">${esc(tr('references'))}</button></div></header><div class="cs-result-scroll">${view==='references'?referenceView():candidateView()}</div>`;
  }
  function paintResults() {
    if(!visible())return;
    const scroll=host.querySelector('.cs-result-scroll')?.scrollTop||0,focused=host.ownerDocument.activeElement;
    const keys=['data-cs-action','data-role','data-id','data-cs-view'].filter(key=>focused?.hasAttribute(key)).map(key=>[key,focused.getAttribute(key)]);
    const sections=referenceSections(),target=host.querySelector('[data-cs-results]');target.innerHTML=resultView();restoreReferenceSections(sections);
    const pane=target.querySelector('.cs-result-scroll');if(pane)pane.scrollTop=scroll;
    if(keys.length){const control=[...target.querySelectorAll('button')].find(node=>!node.disabled&&keys.every(([key,value])=>node.getAttribute(key)===value));control?.focus({preventScroll:true});}
  }
  function paint() {
    if(!visible())return;
    const draft=current();
    const focused=host.ownerDocument.activeElement,keys=['data-cs-field','data-value','data-cs-group','data-cs-input','data-cs-recipe','data-cs-view','data-cs-environment','data-cs-name','data-cs-size','data-target'].filter(key=>focused?.hasAttribute(key)).map(key=>[key,focused.getAttribute(key)]);
    const formScroll=host.querySelector('.cs-form-scroll')?.scrollTop||0;
    const resultScroll=host.querySelector('.cs-result-scroll')?.scrollTop||0,sections=referenceSections();
    const generationOpen=host.querySelector('.cs-generation-settings')?.open,promptOpen=host.querySelector('.cs-prompt')?.open;
    sourcePicker.unmount();loraPicker.close({restoreFocus:false});
    host.innerHTML=`<div class="character-studio creation-workbench">${renderComposerWorkbar({kind:'character',tabs:collection.items.map(item=>({id:item.id,title:named(item),closable:false})),activeId:draft.id,newAttributes:'data-cs-action="new"',openAttributes:'data-cs-action="library"',tabAttributes:id=>`data-cs-action="activate" data-id="${esc(id)}"`,disabled:busy(),toolsHtml:button('save',tr('saveCharacter'),{iconName:'save',disabled:readOnly||!sharedReady})+button('import',tr('importCharacter'),{iconName:'upload',disabled:busy()})+button('export',tr('exportCharacter'),{iconName:'download'})})}
      <header class="studio-heading cs-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">CHARACTER STUDIO</span></div><p>${esc(tr('description'))}</p></header>
      <div class="cs-workspace"><aside class="cs-setup" aria-label="${esc(tr('appearanceTitle'))}">${setupView()}</aside><section class="cs-results" data-cs-results aria-label="${esc(tr('faceCandidates'))}">${resultView()}</section></div>
      <footer class="cs-execution"><div><span class="cs-status-dot${storageError?' is-error':''}"></span><span data-cs-status role="status" aria-live="polite">${esc(statusText())}</span></div><span data-cs-sync-recovery${['conflict','error'].includes(sharedStatus.phase)?'':' hidden'}>${button('retry-save',tr('retrySharedSave'),{iconName:'copy'})}</span>${pending().length?button('recover',tr('checkRequest'),{iconName:'refresh-cw',disabled:polling}):''}<span class="cs-summary" data-cs-summary>${esc(summary())}</span></footer>
      <dialog class="cs-inspect-dialog" data-cs-inspect aria-label="${esc(tr('inspectTitle'))}"></dialog><dialog class="cs-generation-dialog" data-cs-generation-dialog aria-label="${esc(tr('viewSettings'))}"></dialog><input type="file" data-cs-import accept="application/json,.json" hidden><div data-cs-picker></div><div data-cs-lora-host></div>
      <dialog class="cs-library-dialog" data-cs-library aria-label="${esc(tr('library'))}"><header><h2>${esc(tr('library'))}</h2>${button('close-library',tr('close'),{iconName:'x'})}</header><div>${collection.items.map(item=>`<button class="cs-library-row" data-cs-action="activate" data-id="${esc(item.id)}">${item.canonicalId?`<img src="/api/gallery/images/${encodeURIComponent(item.canonicalId)}/thumbnail" alt="">`:icon('image')}<span><strong>${esc(named(item))}</strong><small>${esc(tr(item.canonicalId?'identitySelected':'draft'))}</small></span></button>`).join('')}</div><p>${esc(tr('storageHelp'))}</p></dialog></div>`;
    sourcePicker.mount(host.querySelector('[data-cs-picker]'));sourcePicker.setBusy(busy());restoreReferenceSections(sections);
    if(generationOpen!==undefined)host.querySelector('.cs-generation-settings').open=generationOpen;
    if(promptOpen!==undefined)host.querySelector('.cs-prompt').open=promptOpen;
    host.querySelector('[data-cs-generation-dialog]').addEventListener('close',()=>{generationRole='';paintResults();},{signal:events?.signal});
    const form=host.querySelector('.cs-form-scroll'),result=host.querySelector('.cs-result-scroll');if(form)form.scrollTop=formScroll;if(result)result.scrollTop=resultScroll;
    if(keys.length){const target=[...host.querySelectorAll('button,input,select')].find(node=>keys.every(([key,value])=>node.getAttribute(key)===value));if(target&&!target.disabled)target.focus({preventScroll:true});}
  }
  function referenceSections(){return Object.fromEntries(['cs-body-references','cs-legacy-references'].map(name=>[name,host?.querySelector('.'+name)?.open]));}
  function restoreReferenceSections(values){for(const [name,open] of Object.entries(values)){const node=host?.querySelector('.'+name);if(node&&open!==undefined)node.open=open;}}
  async function refresh() {
    const epoch=++loadEpoch, draft=current(),previousEnvironment=draft.environmentId;loading=true;connectionError='';paint();
    try {
      const data=await api.environments();if(epoch!==loadEpoch)return;
      environments=data.items||[];
      if(!environments.some(row=>row.id===draft.environmentId))draft.environmentId=(environments.find(row=>row.defaultForNewWork)||environments[0])?.id||'';
      if(draft.environmentId){const rows=await Promise.allSettled([api.catalog(draft.environmentId),api.editCatalog(draft.environmentId)]);if(epoch!==loadEpoch)return;if(rows[0].status==='fulfilled')catalog=rows[0].value;else throw rows[0].reason;editCatalog=rows[1].status==='fulfilled'?rows[1].value:null;}
      else{catalog=null;editCatalog=null;}
      if(draft.environmentId!==previousEnvironment)await persist({immediate:true});
    }catch(error){if(epoch===loadEpoch){connectionError=error.message;catalog=null;editCatalog=null;}}
    finally{if(epoch===loadEpoch){loading=false;paint();schedule();}}
  }
  function addDraft(variant=false) {
    if(busy())return;
    if(collection.items.length>=64)throw new Error(tr('limit'));
    const previous=current(),draft=createCharacterDraft(variant?{appearance:{...previous.appearance},environmentId:previous.environmentId,candidateRecipeId:previous.candidateRecipeId,generation:structuredClone(previous.generation),candidatePrompt:previous.candidatePrompt,referenceGeneration:structuredClone(previous.referenceGeneration),referencePrompts:structuredClone(previous.referencePrompts),name:named(previous)+' · '+tr('version')}:{});
    collection.items.push(draft);collection.activeId=draft.id;selectedAsset='';view='candidates';persist();void refresh();
  }
  function candidateSettings(draft) {
    const r=recipe();if(!r?.available)throw new Error(tr('unavailable'));
    const d=r.defaults||{},generation=normalizeCharacterGeneration(draft.generation,{dimensions:r.dimensions}),settings={recipeId:r.id,prompt:characterCandidatePrompt(draft),width:generation.width,height:generation.height,loras:generation.loras,generation:{seed:Math.floor(Math.random()*2147483647),steps:d.steps,cfg:d.cfg,sampler:d.sampler,scheduler:d.scheduler}};
    for(const key of ['modelName','clipName1','clipName2','vaeName'])if(r.modelFields?.[key]?.selected)settings[key]=r.modelFields[key].selected;
    return settings;
  }
  async function submitCandidate() {
    if(readOnly||busy()||current().canonicalId||loading)return;
    const draft=current(),settings=candidateSettings(draft),job={requestId:crypto.randomUUID(),environmentId:draft.environmentId,kind:'candidate',owner:'advanced',status:'pending',settings,appearance:{...draft.appearance},recipeName:recipe().name,createdAt:new Date().toISOString()};
    draft.jobs.push(job);paint();if(!await persist({immediate:true})){draft.jobs.pop();sync.stage?.(structuredClone(collection));paint();throw new Error(tr('saveError'));}
    try{if(!visible())throw new Error(tr('requestPaused'));const result=await api.generateCandidate(job.environmentId,{requestId:job.requestId,settings,name:'Character Studio · '+named(draft)},{owner:job.owner});job.promptId=result.promptId||'';job.status=result.status==='failed'?'failed':'running';}
    catch(error){job.status=error.uncertain?'uncertain':'failed';job.error=error.message;toast(error.message,{kind:'error'});}
    await persist({immediate:true});paintStatus();schedule();
  }
  async function submitReference(role) {
    if(readOnly||busy()||!current().canonicalId||!CHARACTER_REFERENCE_ROLES.includes(role))return;
    const capability=editCatalog?.editing?.flux3ReferenceEdit;
    if(!capability?.available||capability.outputSize?.available!==true)throw new Error(tr('referenceUnavailable'));
    const draft=current();assertReferenceRoom(draft,role);
    const generationSettings=normalizeCharacterGeneration(draft.referenceGeneration[role],{dimensions:capability.outputSize});
    if(generationSettings.loras.length&&capability.loraSupport?.available!==true)throw new Error(tr('referenceLoraUnavailable'));
    const replacementPrompt=characterReferencePrompt(draft,role,{sourceOnly:canonical()?.origin==='assets'});
    const bodyAnchor=role==='bodyBack'&&draft.references.bodyFront?.approved?draft.references.bodyFront:role==='bodyFront'&&draft.references.fullbody?.approved?draft.references.fullbody:canonical();
    const job={requestId:crypto.randomUUID(),environmentId:draft.environmentId,kind:'reference',role,canonicalId:draft.canonicalId,sourceAssetId:bodyAnchor.assetId,width:generationSettings.width,height:generationSettings.height,generationSettings,replacementPrompt,status:'pending',createdAt:new Date().toISOString()};draft.jobs.push(job);paint();if(!await persist({immediate:true})){draft.jobs.pop();sync.stage?.(structuredClone(collection));paint();throw new Error(tr('saveError'));}
    try{
      const source=await api.prepareReferenceSource(job.environmentId,{assetId:job.sourceAssetId});
      job.sourceWidth=source.width;job.sourceHeight=source.height;
      if(!visible())throw new Error(tr('requestPaused'));
      const canvas=host.ownerDocument.createElement('canvas');canvas.width=source.width;canvas.height=source.height;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      const settings={sourceId:source.id,engine:'flux3-reference-edit',operation:'modify',maskDataUrl:canvas.toDataURL('image/png'),replacementPrompt,outputSize:{width:generationSettings.width,height:generationSettings.height},...(generationSettings.loras.length?{loras:generationSettings.loras}:{}),maskExpansion:0,feather:0,contextPadding:null,steps:editCatalog.editing.flux3ReferenceEdit.defaultSteps||16,seed:Math.floor(Math.random()*2147483647)};
      job.settings={...settings};delete job.settings.maskDataUrl;if(!await persist({immediate:true}))throw new Error(tr('saveError'));
      const result=await api.generateReference(job.environmentId,{requestId:job.requestId,settings,name:'Character Studio · '+named(draft)+' · '+role});job.nativeId=result.nativeId||'';job.status=result.status==='failed'?'failed':'running';
    }catch(error){job.status=error.uncertain?'uncertain':'failed';job.error=error.message;toast(error.message,{kind:'error'});}
    await persist({immediate:true});paintStatus();schedule();
  }
  function schedule() {clearTimeout(timer);if(!readOnly&&visible()&&pending().length)timer=setTimeout(()=>void poll(),pollMs);}
  async function poll() {
    if(readOnly||polling)return;const active=pending()[0];if(!active)return;
    polling=true;const {draft,job}=active,before=JSON.stringify(job);
    try{
      const result=job.kind==='candidate'?await api.getCandidateJob(job.environmentId,job.requestId,{owner:job.owner||'legacy'}):await api.getReferenceJob(job.environmentId,job.requestId);
      job.promptId=result.promptId||job.promptId||'';job.nativeId=result.nativeId||job.nativeId||'';
      if(['failed','canceled'].includes(result.status)){job.status=result.status;job.error=tr(result.status==='canceled'?'generationCanceled':'generationFailed');}
      else if(result.status==='complete'){
        job.status='saving';if(!await persist({immediate:true}))throw new Error(tr('saveError'));
        const fileIndex=result.outputs?.[0]?.index;
        if(job.kind==='candidate'&&!Number.isInteger(fileIndex)&&!result.asset?.assetId)throw new Error(tr('outputPending'));
        const saved=result.asset?.assetId?result:job.kind==='candidate'?await api.saveCandidate(job.environmentId,{requestId:job.requestId,fileIndex},{owner:job.owner||'legacy'}):await api.saveReference(job.environmentId,{requestId:job.requestId,name:'Character Studio · '+named(draft)+' · '+job.role});
        const asset=saved.asset||saved;if(!asset.assetId)throw new Error(tr('outputPending'));
        const row={assetId:asset.assetId,sourceId:asset.sourceId||'',environmentId:job.environmentId,requestId:job.requestId,promptId:job.promptId,nativeId:job.nativeId||'',settings:job.settings,recipeName:job.recipeName||'FLUX.3',width:result.result?.width||job.settings?.width||job.width||0,height:result.result?.height||job.settings?.height||job.height||0,approved:false,...(job.appearance?{appearance:{...job.appearance}}:{})};
        if(job.kind==='candidate'){if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);if(draft.id===collection.activeId)selectedAsset=row.assetId;}
        else if(draft.canonicalId===job.canonicalId)replaceReference(draft,job.role,{...row,sourceAssetId:job.sourceAssetId||job.canonicalId});
        job.assetId=row.assetId;job.status='complete';delete job.error;
      } else job.status='running';
    }catch(error){job.error=error.message;job.status='uncertain';}
    finally{polling=false;if(JSON.stringify(job)!==before)await persist({immediate:true});if(visible()){if(terminal(job))paint();else paintStatus();}if(pending()[0]?.job.status!=='uncertain')schedule();}
  }
  async function action(name,node) {
    if(name==='save'){if(!await persist({immediate:true}))throw new Error(storageError||tr('sharedSaveError'));toast(tr('sharedSaved'));return;}
    if(name==='retry-save'){await sync.retryPreservingLocal();sharedReady=true;storageError='';await refresh();return;}
    if(name==='reset-candidate-prompt'){if(busy()||current().canonicalId)return;current().candidatePrompt='';host.querySelector('[data-cs-candidate-prompt]').value=characterCandidatePrompt(current());void persist();return;}
    if(name==='close-generation'){host.querySelector('[data-cs-generation-dialog]').close();generationRole='';paintResults();return;}
    if(name==='reference-settings'||name==='reference')return openReferenceSettings(node.dataset.role);
    if(name==='reference-generate'){const role=node.dataset.role;host.querySelector('[data-cs-generation-dialog]').close();generationRole='';return submitReference(role);}
    if(name==='reset-reference-prompt'){const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;current().referencePrompts[role]='';host.querySelector('[data-cs-reference-prompt="'+role+'"]').value=characterReferencePrompt(current(),role,{sourceOnly:canonical()?.origin==='assets'});void persist();return;}
    if(name==='add-lora'){
      const target=node.dataset.target;if(busy()||target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId)return;
      if(target!=='candidate'&&editCatalog?.editing?.flux3ReferenceEdit?.loraSupport?.available!==true)throw new Error(tr('referenceLoraUnavailable'));
      const draftId=current().id,own=loadEpoch,environmentId=current().environmentId;
      loraTarget=target;const choices=api.allLoraChoices?await api.allLoraChoices(environmentId):api.loraChoices?await api.loraChoices(environmentId):catalog?.options?.loras||[];
      if(!visible()||busy()||own!==loadEpoch||current().id!==draftId||current().environmentId!==environmentId||target!=='candidate'&&(!host.querySelector('[data-cs-generation-dialog]')?.open||generationRole!==target))return;
      loraPicker.open({host:host.querySelector('[data-cs-lora-host]'),environmentId:current().environmentId,files:Array.isArray(choices)?choices:choices.items||[],focusReturn:()=>host?.querySelector('[data-cs-action="add-lora"][data-target="'+target+'"]')?.focus()});return;
    }
    if(name==='remove-lora'){const target=node.dataset.target,index=Number(node.dataset.index);if(busy()||target==='candidate'&&current().canonicalId||target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target))return;generation(target).loras.splice(index,1);void persist();paintLoras(target);return;}
    if(name==='refresh'){if(!readOnly){if(dirty&&!await persist({immediate:true}))return;await sync.loadLatest({apply:true});}return refresh();}if(name==='recover')return poll();
    if(name==='preview'){selectedAsset=node.dataset.id;paintResults();return;}
    if(name==='open-asset'){const row=selectedRow();if(row)openMedia(row.assetId,{mediaType:'image'});return;}
    if(name==='inspect-reference'){
      const row=current().references[node.dataset.role],base=canonical();if(!row||!base)return;
      const dialog=host.querySelector('[data-cs-inspect]');
      const figure=(value,label)=>'<figure><div class="cs-compare-frame"><img src="'+esc(imageUrl(value))+'" alt="'+esc(label)+'"></div><figcaption>'+esc(label)+'</figcaption><label class="cs-compare-zoom"><span>'+esc(tr('viewZoom'))+'</span><input type="range" data-cs-zoom min="1" max="3" step="0.1" value="1" aria-label="'+esc(tr('zoomFor',{view:label}))+'"><output>100%</output></label></figure>';
      dialog.innerHTML='<header><h2>'+esc(tr('inspectTitle'))+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><div class="cs-inspect-images">'+figure(base,tr('canonical'))+figure(row,tr('role_'+node.dataset.role))+'</div><p class="cs-muted">'+esc(tr('zoomHelp'))+'</p>';dialog.showModal();return;
    }
    if(name==='close-inspect'){host.querySelector('[data-cs-inspect]').close();return;}
    if(name==='reference-history'){
      const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;
      const history=current().referenceHistory[role]||[],dialog=host.querySelector('[data-cs-inspect]');
      dialog.innerHTML='<header><h2>'+esc(tr('referenceHistoryTitle',{view:tr('role_'+role)}))+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><p class="cs-muted">'+esc(tr('referenceHistoryHelp'))+'</p><div class="cs-history-grid">'+history.map((row,index)=>'<article><img src="'+esc(imageUrl(row))+'" alt="'+esc(tr('previousImage',{number:index+1}))+'"><p>'+esc(row.name||row.recipeName||tr('previousImage',{number:index+1}))+'</p>'+button('restore-reference',tr('restoreReference'),{attributes:'data-role="'+role+'" data-index="'+index+'"',disabled:busy(),iconName:'copy'})+'</article>').join('')+'</div>';
      dialog.showModal();return;
    }
    if(name==='library'){host.querySelector('[data-cs-library]').showModal();return;}
    if(name==='close-library'){host.querySelector('[data-cs-library]').close();return;}
    if(name==='copy-prompt'){await host.ownerDocument.defaultView.navigator.clipboard.writeText(characterCandidatePrompt(current()));toast(tr('copied'));return;}
    if(name==='export'){
      const text=store.exportJSON({items:[current()],activeId:current().id}),blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob),link=host.ownerDocument.createElement('a');link.href=url;link.download='awiw-character-'+current().id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);return;
    }
    if(busy())return;
    if(name==='new'||name==='variant')return addDraft(name==='variant');
    if(name==='activate'){if(!collection.items.some(item=>item.id===node.dataset.id))return;collection.activeId=node.dataset.id;selectedAsset=current().canonicalId||'';view=current().canonicalId?'references':'candidates';persist();return refresh();}
    if(name==='generate')return submitCandidate();
    if(name==='assets'){sourceTarget='';sourceSelection++;return sourcePicker.openAssets();}
    if(name==='reference-assets'){
      if(!current().canonicalId||!CHARACTER_REFERENCE_ROLES.includes(node.dataset.role))return;
      sourceTarget=node.dataset.role;sourceSelection++;return sourcePicker.openAssets();
    }
    if(name==='restore-reference'){
      const role=node.dataset.role,index=Number(node.dataset.index);if(!CHARACTER_REFERENCE_ROLES.includes(role)||!Number.isSafeInteger(index))return;
      const draft=current(),history=draft.referenceHistory[role]||[],previous=history[index];if(!previous)return;
      const retained=[...history],existing=draft.references[role];assertReferenceRoom(draft,role);
      if(existing&&!retained.some(row=>row.assetId===existing.assetId))retained.push({...existing});
      draft.referenceHistory[role]=retained;draft.references[role]={...previous,canonicalId:draft.canonicalId,approved:false};
      persist();host.querySelector('[data-cs-inspect]').close();paintResults();return;
    }
    if(name==='confirm'){
      if(current().canonicalId)return;const row=selectedRow();if(!row)return;if(row.appearance)current().appearance={...row.appearance};current().canonicalId=row.assetId;current().references.front={...row,approved:true};view='references';persist();paint();return;
    }
    if(name==='approve'||name==='unapprove'){const row=current().references[node.dataset.role];if(row){row.approved=name==='approve';persist();paintResults();}return;}
    if(name==='video'){const row=canonical();if(!readOnly&&!await persist({immediate:true}))throw new Error(tr('sharedSaveError'));if(row&&openInfluencer)openInfluencer({characterId:current().id});else if(row&&!readOnly&&openVideo)openVideo({assetId:row.assetId,environmentId:row.environmentId||current().environmentId,name:named(current())});return;}
    if(name==='import'){host.querySelector('[data-cs-import]').click();return;}

  }
  async function importFile(file) {
    if(!file||busy())return;if(file.size>4*1024*1024)throw new Error(tr('importTooLarge'));
    const incoming=store.importJSON(await file.text()),existing=new Set(collection.items.map(item=>item.id));
    const rows=incoming.items.map(item=>existing.has(item.id)?{...item,id:crypto.randomUUID(),name:named(item)+' · '+tr('imported')}:item);
    if(collection.items.length+rows.length>64)throw new Error(tr('limit'));
    collection.items.push(...rows);if(rows.length)collection.activeId=rows[0].id;selectedAsset=current().canonicalId||'';view=current().canonicalId?'references':'candidates';persist();await refresh();
  }
  function mount(target) {
    unmount();host=target;events=new AbortController();const signal=events.signal;paint();
    host.addEventListener('click',event=>{
      const field=event.target.closest('[data-cs-field]'),group=event.target.closest('[data-cs-group]'),tab=event.target.closest('[data-cs-view]'),control=event.target.closest('[data-cs-action]');
      if(field&&!field.disabled&&!busy()&&!current().canonicalId){current().appearance[field.dataset.csField]=field.dataset.value;persist();paint();return;}
      if(group){activeGroup=group.dataset.csGroup;const form=host.querySelector('.cs-form-scroll');if(form)form.scrollTop=0;paint();return;}
      if(tab){view=tab.dataset.csView;paintResults();return;}
      if(control&&!control.disabled)void action(control.dataset.csAction,control).catch(error=>toast(error.message,{kind:'error'}));
    },{signal});
    host.addEventListener('input',event=>{
      if(event.target.matches('[data-cs-zoom]')){const scale=Math.max(1,Math.min(3,Number(event.target.value)||1)),figure=event.target.closest('figure'),frame=figure.querySelector('.cs-compare-frame');figure.style.setProperty('--cs-compare-zoom',String(scale));figure.querySelector('output').textContent=Math.round(scale*100)+'%';frame.scrollLeft=(frame.scrollWidth-frame.clientWidth)/2;return;}
      if(event.target.matches('[data-cs-name]')&&!busy()){current().name=event.target.value;persist();}
      if(event.target.matches('[data-cs-reference-prompt]')&&!busy()){const role=event.target.dataset.csReferencePrompt;if(CHARACTER_REFERENCE_ROLES.includes(role)){current().referencePrompts[role]=event.target.value;void persist();}}
      if(event.target.matches('[data-cs-candidate-prompt]')&&!busy()&&!current().canonicalId){current().candidatePrompt=event.target.value;void persist();}
      if(event.target.matches('[data-cs-size],[data-cs-lora-weight]')&&!busy()){
        const node=event.target,target=node.dataset.target;
        if(target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId||!node.value.trim())return;
        const settings=generation(target),next={...settings,loras:settings.loras.map(row=>({...row}))};
        if(node.matches('[data-cs-size]'))next[node.dataset.csSize]=Number(node.value);
        else{const index=Number(node.dataset.index);if(!next.loras[index]||!['strengthModel','strengthClip'].includes(node.dataset.csLoraWeight))return;next.loras[index][node.dataset.csLoraWeight]=Number(node.value);}
        try{Object.assign(settings,normalizeCharacterGeneration(next));void persist();}catch{/* Keep an incomplete numeric edit until change validation. */}
      }
    },{signal});
    host.addEventListener('change',event=>{
      const node=event.target;
      if(node.matches('[data-cs-import]')){const file=node.files?.[0];node.value='';void importFile(file).catch(error=>toast(error.message,{kind:'error'}));return;}
      if(busy())return;
      if(node.matches('[data-cs-size],[data-cs-size-preset],[data-cs-lora-weight]')){
        const target=node.dataset.target;if(target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId)return;
        const settings=generation(target);
        try{
          let next={...settings,loras:settings.loras.map(row=>({...row}))};
          if(node.matches('[data-cs-size-preset]')){if(node.value==='custom')return;const [width,height]=node.value.split('x').map(Number);next={...next,width,height};}
          else if(node.matches('[data-cs-size]'))next[node.dataset.csSize]=Number(node.value);
          else{const index=Number(node.dataset.index);if(!next.loras[index]||!['strengthModel','strengthClip'].includes(node.dataset.csLoraWeight))return;next.loras[index][node.dataset.csLoraWeight]=Number(node.value);}
          Object.assign(settings,normalizeCharacterGeneration(next));void persist();
        }catch(error){toast(error.message,{kind:'error'});}
        for(const key of ['width','height']){const input=host.querySelector('[data-cs-size="'+key+'"][data-target="'+target+'"]');if(input)input.value=String(settings[key]);}
        const preset=host.querySelector('[data-cs-size-preset][data-target="'+target+'"]');if(preset){const value=settings.width+'x'+settings.height;preset.value=[...preset.options].some(row=>row.value===value)?value:'custom';}
        return;
      }
      if(node.matches('[data-cs-input]')&&!current().canonicalId){current().appearance[node.dataset.csInput]=node.value;persist();paint();}
      if(node.matches('[data-cs-recipe]')&&!current().canonicalId){current().candidateRecipeId=node.value;persist();paint();}
      if(node.matches('[data-cs-environment]')){current().environmentId=node.value;persist();void refresh();}
      if(node.matches('[data-cs-name]'))paint();
    },{signal});
    void (async()=>{const own=loadEpoch;try{if(!readOnly){await sync.initialize();if(own!==loadEpoch||!visible())return;sharedReady=true;}await refresh();}catch(error){storageError=error.message;paint();}})();
  }
  function unmount() {clearTimeout(saveTimer);if(dirty&&sharedReady)void persist({immediate:true});loadEpoch++;sourceSelection++;sourceTarget='';clearTimeout(timer);events?.abort();sourcePicker.unmount();loraPicker.unmount();host=null;}
  return {mount,unmount};
}
