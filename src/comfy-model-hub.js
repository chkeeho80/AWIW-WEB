import {t,getLocale} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import {createComfyRegionPanel} from './comfy-region-panel.js';
import {modelHubVariantStatus,modelHubDefaultVariant,modelHubBundleStatus} from './comfy-model-hub-status.js';
import './locales/comfy-model-hub.js';
import {readModelHubTarget} from './composer-hints.js';

const tr=(key,values)=>t('comfyModelHub.'+key,values);
const uiText=(en,ko)=>getLocale()==='ko'?ko:en;
const catalogText=(record,field)=>record.translations?.[getLocale()]?.[field]??record[field]??'';
const activeStatuses=new Set(['queued','running','canceling']);
const bytes=value=>Number.isFinite(value)&&value>=0?value>=1024**3?(value/1024**3).toFixed(1)+' GiB':value>=1024**2?(value/1024**2).toFixed(1)+' MiB':Math.round(value/1024)+' KiB':tr('sizeUnchecked');
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};

export function createComfyModelHub({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},chooseFolder,folderPicker}={}){
  let host=null,events=null,epoch=0,environmentId='',bundles=[],selectedId='',query='',family='',selection=new Map(),jobs=[],loading=false,busy=false,error='',errorUrl='',errorCode='',progressMessage='',dialog=null,review=null,poll=null,polling=false,inventory=null,discoveryNote='',locationsOpen=false,target={};
  const pinnedOpen=new Set();
  const collapsedComponents=new Set();
  const initializedComponents=new Set();
  const picker=folderPicker||createFolderPicker({esc});
  const catalogPanel=createComfyRegionPanel({key:'model-hub',label:()=>tr('bundles'),defaultWidth:280,min:220,max:440,maxRatio:.38});
  const pickFolder=chooseFolder||(options=>picker.choose(options));
  const route=path=>'/model-hub'+path;
  const selected=()=>bundles.find(bundle=>bundle.id===selectedId);
  const targetedSubset=()=>Array.isArray(target.componentIds)&&(!target.bundleId||selectedId===target.bundleId);
  const invalidSubset=()=>targetedSubset()&&(!target.bundleId||!target.componentIds.length||target.componentIds.some(id=>!selected()?.components.some(component=>component.id===id)));
  const key=(component)=>selectedId+':'+component.id;
  function choice(component){
    const stored=selection.get(key(component)),previous=component.variants?.find(item=>item.id===stored?.variantId);
    const keepPrevious=!stored?.automatic||previous?.status==='verified';
    const next=modelHubDefaultVariant(component,keepPrevious?stored?.variantId:undefined);
    const variant=stored?.automatic&&previous&&next?.status!=='verified'?previous:next;
    if(variant?.status==='verified'&&(!stored?.variantId||stored.automatic))selection.set(key(component),{...(stored?.variantId===variant.id?stored:{included:stored?.included}),variantId:variant.id,automatic:true});
    const destination=variant?.destinations?.find(item=>item.id===stored?.destinationId)||variant?.destinations?.find(item=>item.id===variant.destinationId)||variant?.destinations?.[0];
    const destinationPath=stored?.variantId===variant?.id&&typeof stored?.destinationPath==='string'?stored.destinationPath:'';
    return{variant,destination,destinationPath,included:stored?.included??(targetedSubset()?target.componentIds.includes(component.id):component.required!==false)};
  }
  const button=(action,label,disabled=false,primary=false,value='')=>`<button type="button" class="button${primary?' primary':''}" data-model-hub="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  const badge=(status,label=status)=>`<span class="mh-badge" data-status="${esc(status||'unknown')}">${esc(tr(label||'unknown'))}</span>`;
  const bundleBadge=bundle=>{if(bundle.runtimeAvailability){const current=bundle.runtimeAvailability,status=current.ready?'ready':current.modelReady?'runtime-missing':current.status==='unknown'?'unknown':'model-missing';return badge('voice-'+status,'voice-'+status);}const status=modelHubBundleStatus(bundle);return badge(status,'bundle-'+status);};
  const variantStatus=modelHubVariantStatus;
  function sources(bundle){return(bundle.sources||[]).map(source=>{const url=safeUrl(source.url);return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(catalogText(source,'label')||source.author||tr('officialSource'))} ↗</a>`:'';}).join('');}
  function locationsView(){
    if(!inventory)return '';
    const folders=Array.isArray(inventory.folders)?inventory.folders:[],manual=Array.isArray(inventory.manualFolders)?inventory.manualFolders:[],warnings=Array.isArray(inventory.warnings)?inventory.warnings:[];
    return `<details class="mh-locations" data-hub-locations ${locationsOpen?'open':''}><summary><strong>${tr('searchedLocations')}</strong><span>${esc(tr('locationCount',{count:new Set(folders.map(item=>item.path)).size}))}${inventory.configSource?' · '+esc(tr(inventory.configSource==='running'?'runningPaths':'presetPaths')):''}${inventory.presetName?' · '+esc(inventory.presetName):''}</span></summary><div class="mh-locations-body"><p>${tr('locationsHelp')}</p><dl>${folders.map(item=>`<div><dt>${esc(item.label||item.role)}</dt><dd><code>${esc(item.path)}</code></dd></div>`).join('')}</dl>${manual.length?`<h4>${tr('manualFolders')}</h4><p>${tr('manualFoldersHelp')}</p>${manual.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${inventory.extraConfigFiles?.length?`<h4>${tr('extraConfigurations')}</h4>${inventory.extraConfigFiles.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${warnings.map(value=>`<p class="mh-warning">${esc(typeof value==='string'?value:value.message)}</p>`).join('')}<a class="button" href="#comfy/launcher">${tr('openLauncher')}</a></div></details>`;
  }
  function matchesView(variant){
    const matches=Array.isArray(variant.matches)?variant.matches:[];
    if(!matches.length)return '';
    return `<ul class="mh-matches">${matches.map(match=>`<li data-match="${esc(match.match)}"><div><span>${esc(tr(match.match==='sha256'?(match.configured?'matchVerified':'matchOutside'):match.match==='mismatch'?'matchMismatch':match.configured===false?'matchFilenameOutside':'matchFilename'))}</span>${match.match==='sha256'&&match.configured&&String(match.path).split(/[\\/]/).at(-1).toLowerCase()!==String(variant.filename).toLowerCase()?`<small>${tr('renamedFile')}</small>`:''}</div><code>${esc(match.path)}</code>${match.sha256||match.match==='mismatch'?`<details><summary>${tr('fileComparison')}</summary><dl><dt>${tr('localFile')}</dt><dd>${Number.isSafeInteger(match.sizeBytes)?`<span>${esc(match.sizeBytes.toLocaleString())} bytes</span>`:''}${match.sha256?`<code>SHA256 ${esc(match.sha256)}</code>`:''}</dd><dt>${tr('officialFile')}</dt><dd>${Number.isSafeInteger(variant.sizeBytes)?`<span>${esc(variant.sizeBytes.toLocaleString())} bytes</span>`:''}${variant.sha256?`<code>SHA256 ${esc(variant.sha256)}</code>`:''}</dd></dl></details>`:''}</li>`).join('')}</ul>`;
  }
  function routingView(destination){
    if(!destination?.routingRule)return '';
    const rule=['category','kind','hub','comfy','one-time'].includes(destination.routingRule)?destination.routingRule:'comfy';
    return `<p class="mh-path mh-routing"><span>${esc(tr('folderRule'))}: ${esc(tr('routing-'+rule))}</span>${destination.loaderRoot?`<code>${esc(destination.loaderRoot)}</code>`:''}<a href="#settings/downloads">${tr('downloadSettings')} ↗</a></p>${destination.configured===false?`<p class="mh-warning mh-connection-help">${tr('loaderConnectionHelp')}</p>`:''}`;
  }
  function componentView(component){
    const {variant,destination,destinationPath,included}=choice(component);if(!variant)return '';
    const url=safeUrl(variant.sourceUrl),present=['present','verified'].includes(variant.status),name=catalogText(component,'label')||component.role;
    if(!initializedComponents.has(key(component))){initializedComponents.add(key(component));collapsedComponents.add(key(component));}
    const collapsed=collapsedComponents.has(key(component)),id='mh-component-'+encodeURIComponent(key(component)),variantName=catalogText(variant,'label')||variant.id;
    const alternatives=(component.variants||[]).filter(item=>item.id!==variant.id&&item.status==='verified');
    const selectedAutomatically=selection.get(key(component))?.automatic&&variant.status==='verified'&&variant.id!==component.defaultVariantId;
    const voiceFile=variant.runtimePresence?.present===true?variant.runtimePresence:null;
    return `<article class="mh-component" data-file-status="${esc(voiceFile?'voice-used':variantStatus(variant))}" data-component-role="${esc(component.role||'')}" data-collapsed="${collapsed}"><header><input type="checkbox" data-hub-include="${esc(component.id)}" aria-labelledby="${esc(id)}-name ${esc(id)}-required" ${included?'checked':''} ${busy?'disabled':''}><button type="button" class="mh-component-toggle" data-model-hub="toggle-component" data-value="${esc(component.id)}" aria-expanded="${!collapsed}" aria-controls="${esc(id)}-body ${esc(id)}-footer" aria-label="${esc(tr(collapsed?'expandComponent':'collapseComponent',{name}))}"><span class="mh-component-title"><strong id="${esc(id)}-name">${esc(name)}</strong><small id="${esc(id)}-required">${esc(tr(component.required===false?'optional':'required'))} · ${esc(variantName)}</small><small class="mh-row-filename" title="${esc(variant.filename)}">${esc(variant.filename)}</small></span><span class="mh-component-chevron" aria-hidden="true">${icon('chevron-down')||'⌄'}</span></button><span class="mh-row-source">${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(url).hostname==='huggingface.co'?'HF':new URL(url).hostname.replace(/^www\./,''))}</a>`:''}</span><span class="mh-row-size">${esc(bytes(variant.sizeBytes))}</span><code class="mh-row-destination" title="${esc(destinationPath||destination?.path||'')}">${esc(destinationPath||destination?.path||'')}</code><div class="mh-component-status">${voiceFile?`${badge('voice-used','voiceUsedFile')}<small>${tr('voicePinnedFile')}: ${esc(tr(variantStatus(variant)))}</small>`:badge(variantStatus(variant))}</div></header>
      <div class="mh-component-body" id="${esc(id)}-body" ${collapsed?'hidden':''}><div class="mh-component-selection"><div class="mh-component-fields">${component.variants.length>1?`<label><span>${tr('variant')}</span><select data-hub-variant="${esc(component.id)}" ${busy?'disabled':''}>${component.variants.map(item=>`<option value="${esc(item.id)}" ${item.id===variant.id?'selected':''}>${esc(catalogText(item,'label')||item.filename)} · ${esc(tr(variantStatus(item)))}</option>`).join('')}</select></label>`:`<div class="mh-single-variant"><span>${tr('variant')}</span><strong>${esc(variantName)}</strong></div>`}<div class="mh-file"><span class="mh-file-label">${tr('officialFile')}</span><strong title="${esc(variant.filename)}">${esc(variant.filename)}</strong><small>${esc(variant.repo||bytes(variant.sizeBytes))}</small></div></div>
      ${selectedAutomatically?`<p class="mh-selection-note">${tr('existingVariantSelected')}</p>`:''}
      ${alternatives.length?`<div class="mh-alternatives"><span>${tr('existingAlternatives')}</span>${alternatives.map(item=>`<button type="button" class="button" data-hub-existing-variant="${esc(component.id)}" data-value="${esc(item.id)}" ${busy?'disabled':''}>${esc(tr('useExistingVariant',{variant:catalogText(item,'label')||item.filename}))}</button>`).join('')}</div>`:''}
      </div><div class="mh-component-availability">${voiceFile?`<p class="mh-path mh-voice-file"><span>${tr('voiceUsedFile')}</span><code>${esc(voiceFile.path)}</code></p><div class="mh-pinned-status"><span>${tr('voicePinnedFile')}</span>${badge(variantStatus(variant))}</div>`:''}
      ${variant.matches?.length?matchesView(variant):(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr(variant.status==='verified'?'verifiedHelp':variant.status==='conflict'?'matchMismatch':'presentHelp')}</span>${variant.installedPaths.map(path=>`<code>${esc(typeof path==='string'?path:path.path)}</code>`).join('')}</p>`:''}
      ${!voiceFile&&!variant.matches?.length&&!(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr('localFile')}</span><strong>${esc(tr(variantStatus(variant)))}</strong></p>`:''}</div><div class="mh-component-destination">
      ${!present&&(variant.status!=='outside-paths'||variant.connectionAvailable===true)?`<div class="mh-destination"><span>${tr('destination')}</span><div class="mh-destination-controls">${destinationPath?`<code class="mh-destination-path" data-hub-destination-path="${esc(component.id)}">${esc(destinationPath)}</code>`:variant.destinations?.length?`<select data-hub-destination="${esc(component.id)}" title="${esc(destination?.path||'')}" aria-label="${esc(tr('destination'))}" ${busy?'disabled':''}>${variant.destinations.map(item=>`<option value="${esc(item.id)}" ${item.id===destination?.id?'selected':''}>${esc(item.path)}</option>`).join('')}</select>`:`<small class="mh-warning">${tr('noDestination')}</small>`}${button('browse-destination','browseDestination',busy,false,component.id)}</div>${destinationPath?`<div class="mh-destination-reset">${button('reset-destination','useDefaultDestination',busy,false,component.id)}</div>`:''}<small class="mh-destination-help">${tr('oneTimeDestinationHelp')}</small></div>`:''}
      ${routingView(destinationPath?{routingRule:'one-time'}:destination)}
      ${variant.status==='outside-paths'?`<p class="mh-outside-help">${tr(variant.connectionAvailable===true?'outsideConnectHelp':'outsideHelp')} <a href="#comfy/launcher">${tr('openLauncher')} ↗</a></p>`:''}
      ${!present&&variant.candidateCount>0?`<p class="mh-candidate-help">${esc(tr('candidateHelp',{count:variant.candidateCount}))}</p>`:''}
      </div></div><footer id="${esc(id)}-footer" ${collapsed?'hidden':''}>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>`:''}${['gated','unavailable'].includes(variant.remoteStatus)?`<details class="mh-source-status"><summary>${esc(tr(variant.remoteStatus))}</summary><p>${tr('sourceStatusHelp')}</p>${variant.remoteReason?`<p>${esc(variant.remoteReason)}</p>`:''}</details>`:''}${variant.status==='conflict'?`<span class="mh-warning">${tr('conflictHelp')}</span>`:''}${variant.presetCompatible===false?`<p class="mh-variant-note">${tr('manualVariant')}</p>`:''}${variant.note&&variant.presetCompatible!==false?`<details class="mh-variant-note"><summary>${tr('fileNotes')}</summary><p>${esc(catalogText(variant,'note'))}</p></details>`:''}</footer></article>`;
  }
  function toggleComponent(button){
    const component=selected()?.components.find(item=>item.id===button.dataset.value),card=button.closest('.mh-component');if(!component||!card)return;
    const collapsed=button.getAttribute('aria-expanded')==='true',name=catalogText(component,'label')||component.role;
    collapsed?collapsedComponents.add(key(component)):collapsedComponents.delete(key(component));card.dataset.collapsed=String(collapsed);button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',tr(collapsed?'expandComponent':'collapseComponent',{name}));
    for(const section of card.querySelectorAll(':scope > .mh-component-body, :scope > footer'))section.hidden=collapsed;
  }
  function voiceAvailabilityView(bundle){
    const current=bundle.runtimeAvailability;if(!current)return '';
    const sourceName=current.environmentName||(current.inSelectedEnvironment?current.selectedEnvironmentName:'');
    return `<section class="mh-voice-availability" data-hub-voice-availability><div><strong>${esc(tr(current.ready?'voiceReadyTitle':current.modelReady?'voiceRuntimeNeeded':current.status==='unknown'?'voiceInspectTitle':'voiceModelNeeded'))}</strong><p>${esc(tr('voiceScopeHelp'))}</p></div>${current.modelReady?`<dl><dt>${tr('voiceModelFolder')}</dt><dd><code>${esc(current.modelPath)}</code></dd>${sourceName?`<dt>${tr('voiceEnvironment')}</dt><dd>${esc(sourceName)}</dd>`:''}</dl>`:''}${!current.ready?`<p class="mh-warning">${esc(tr(current.modelReady?'voiceRuntimeHelp':current.status==='unknown'?'voiceInspectUnknown':'voiceModelHelp'))}</p>`:`<p class="mh-voice-ready-help">${tr('voiceNoDownload')}</p>`}</section>`;
  }
  function selectionSummary(bundle,actions){
    const included=(bundle.components||[]).map(choice).filter(row=>row.included&&row.variant),pending=included.filter(row=>row.variant.status!=='verified');
    const known=pending.every(row=>Number.isSafeInteger(row.variant.sizeBytes)&&row.variant.sizeBytes>=0),size=pending.reduce((sum,row)=>sum+(Number.isSafeInteger(row.variant.sizeBytes)?row.variant.sizeBytes:0),0);
    return `<aside class="mh-review-sidebar"><section><h3>${esc(uiText('Files to review','검토할 파일'))}</h3><ul>${pending.map(row=>`<li><span>${esc(row.variant.filename)}</span><small>${esc(bytes(row.variant.sizeBytes))}</small></li>`).join('')||`<li>${esc(uiText('Selected files are already verified.','선택한 파일은 모두 검증되어 있어요.'))}</li>`}</ul><div class="mh-review-size"><strong>${esc(uiText('Selected file size','검토 대상 용량'))}</strong><span>${esc(known?bytes(size):uiText('Not fully known','일부 용량 미확인'))}</span></div><p>${esc(uiText('The review checks which files actually need downloading and confirms their destinations.','검토에서 실제 다운로드할 파일과 저장 위치를 다시 확인해요.'))}</p></section><section class="mh-readiness-steps"><h3>${esc(uiText('Three separate checks','세 가지를 따로 확인해요'))}</h3><dl><div><dt>1 · ${esc(uiText('Download files','다운로드 파일'))}</dt><dd>${included.filter(row=>row.variant.status==='verified').length}/${included.length} ${esc(uiText('verified','검증됨'))}</dd></div><div><dt>2 · ${esc(uiText('Library sync','라이브러리 동기화'))}</dt><dd>${esc(uiText('Checked after registration','등록 후 확인'))}</dd></div><div><dt>3 · ${esc(uiText('Generation readiness','생성 준비'))}</dt><dd>${esc(bundle.runtimeAvailability?.ready===true?uiText('Ready','준비됨'):uiText('Separate check needed','별도 확인 필요'))}</dd></div></dl><p>${esc(uiText('Downloaded files do not by themselves confirm matching nodes, versions or a working generation environment.','파일을 모두 받아도 노드·버전이나 실행 환경이 맞는지는 별도로 확인해야 해요.'))}</p></section>${actions}</aside>`;
  }
  function detail(){
    const bundle=selected();if(!bundle)return `<header class="mh-detail-heading"><h2>${tr('bundleDetails')}</h2></header>${statusView()}<div class="mh-detail-body" data-bundle-id=""><p class="mh-empty">${tr('chooseBundle')}</p><div data-hub-jobs>${jobView()}</div></div>`;
    const included=(bundle.components||[]).map(choice).filter(item=>item.included&&item.variant),outside=included.some(item=>item.variant.status==='outside-paths'&&item.variant.connectionAvailable!==true),canReview=!invalidSubset()&&included.length>0&&!outside&&included.every(item=>!!(item.destinationPath||item.destination));
    const installedVoice=bundle.runtimeAvailability?.modelReady===true;
    const actions=`<footer class="mh-detail-actions" ${installedVoice&&!pinnedOpen.has(bundle.id)?'hidden':''}><p>${tr(outside?'outsideReviewHelp':'reviewHelp')}</p>${button('review','reviewDownloads',busy||loading||!canReview,true)}</footer>`;
    const files=`${locationsView()}<section class="mh-discovery"><div><strong>${tr('alreadyHaveFiles')}</strong><p>${tr('discoveryHelp')}</p></div><div>${button('check-existing','checkExisting',busy||loading||!included.length)}${button('browse-existing','browseExisting',busy||loading||!included.length)}</div></section>
        ${discoveryNote?`<p class="mh-discovery-note" role="status">${esc(discoveryNote)}</p>`:''}<div class="mh-files-heading"><div><span class="studio-eyebrow">${tr('fileSelection')}</span><h3>${tr('bundleDetails')}</h3></div><span>${esc(tr('selectedComponents',{count:included.length}))}</span></div><div class="mh-table-heading" aria-hidden="true"><span>${esc(uiText("Component","구성 요소"))}</span><span>${esc(uiText("Source","출처"))}</span><span>${esc(uiText("Size","크기"))}</span><span>${esc(uiText("Destination","저장 위치"))}</span><span>${esc(uiText("Status","상태"))}</span></div><div class="mh-components">${(bundle.components||[]).map(componentView).join('')}</div>`;
    return `<div class="mh-detail-main"><header class="mh-detail-heading"><div><span class="mh-eyebrow">${esc(bundle.family||'')}</span><h2>${esc(bundle.name)}</h2></div>${bundleBadge(bundle)}</header>
      ${statusView()}<div class="mh-detail-body" data-bundle-id="${esc(bundle.id)}"><div data-hub-jobs>${jobView()}</div>
        ${voiceAvailabilityView(bundle)}<section class="mh-overview"><div class="mh-overview-copy"><span class="studio-eyebrow">${tr('bundleOverview')}</span><p class="mh-summary">${esc(catalogText(bundle,'summary'))}</p>${bundle.runtimeAvailability?'':`<p class="mh-availability-help">${tr('availabilityHelp')}</p>`}</div><div class="mh-overview-origin"><div class="mh-sources"><span>${tr('officialSources')}</span>${sources(bundle)}</div>
        ${bundle.dependencies?.length?`<div class="mh-dependencies">${bundle.dependencies.map(item=>`<p>${esc(typeof item==='string'?item:catalogText(item,'label')||item.name||item.message||'')}${safeUrl(item?.url)?` <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>`:''}</p>`).join('')}</div>`:''}</div></section>
        ${installedVoice?`<details class="mh-pinned-files" data-hub-pinned="${esc(bundle.id)}" ${pinnedOpen.has(bundle.id)?'open':''}><summary>${tr('voicePinnedDetails')}</summary><p>${tr('voicePinnedHelp')}</p>${files}</details>`:files}
      </div></div>${selectionSummary(bundle,actions)}`;
  }
  function statusView(){
    return `${target.returnTo?`<div class="mh-return"><a class="button" data-hub-return href="#${esc(target.returnTo)}">${esc(tr('returnToWork'))}</a><p class="small muted">${esc(tr('returnToWorkHelp'))}</p></div>`:''}${target.bundleId&&!loading&&!selected()?`<p class="mh-warning" role="status">${esc(tr('targetBundleUnavailable',{bundle:target.bundleId}))}</p>`:''}${!loading&&invalidSubset()?`<p class="mh-warning" role="alert">${esc(tr('targetComponentsUnavailable'))}</p>`:''}${progressMessage?`<p class="mh-checking" role="status">${esc(tr(progressMessage))}</p>`:''}${error?`<div class="mh-error" role="alert">${esc(error)}${errorCode==='existing-outside-model-paths'?` <a href="#comfy/launcher">${tr('openLauncher')} ↗</a>`:''}${errorUrl?` <a href="${esc(errorUrl)}" target="_blank" rel="noopener noreferrer">${tr('officialSource')} ↗</a>`:''}</div>`:''}`;
  }
  function jobView(){
    const relevant=jobs.filter(job=>job.environmentId===environmentId&&(activeStatuses.has(job.status)||['failed','interrupted','canceled'].includes(job.status)&&job.retryable||job.status==='complete'&&(job.warning||job.hasWarning||job.loaderConnection?.restartRequired===true||['restart-required','needs-connection'].includes(job.loaderConnection?.status))));
    if(!relevant.length)return '';
    return `<section class="mh-jobs" aria-label="${tr('activeDownloads')}"><header><h3>${tr('activeDownloads')}</h3><a href="#tasks/all?domain=comfy&amp;scope=comfy-model-downloads">${tr('tasks')} ↗</a></header>${relevant.map(job=>{
      const progress=Number.isFinite(job.totalBytes)&&job.totalBytes>0?Math.min(100,Math.max(0,(job.bytes||0)/job.totalBytes*100)):null,active=activeStatuses.has(job.status),resumable=!active&&job.retryable&&job.resumeAvailable===true;
      const engine=job.transfer?.engine==='aria2'?'aria2Downloader':job.transfer?.engine==='builtin'?'builtinDownloader':'';
      const transfer=engine?`<p class="mh-job-transfer">${esc(tr(engine))}${engine==='aria2Downloader'&&job.transfer.resumed===true?' · '+esc(tr(active?'resumingDownload':'resumedDownload')):''}</p>`:'';
      const retryHelp=!active&&job.retryable?`<p class="mh-job-retry-help">${resumable?`<strong>${esc(tr('resumeAvailable'))}</strong> · `:''}${esc(tr(resumable?'retryResumeHelp':'retryRestartHelp'))}</p>`:'';
      const connection=job.loaderConnection,needsRestart=connection?.restartRequired===true||connection?.status==='restart-required',needsConnection=connection?.status==='needs-connection';
      const nextStep=needsRestart?'restartRequired':needsConnection?'connectionRequired':connection?.status==='connected'?'loaderConnected':'';
      const attention=nextStep?`<p class="mh-warning mh-job-connection" role="status">${tr(nextStep)}</p>`:'';
      const completed=job.status==='complete';
      return `<article data-hub-job="${esc(job.id)}"><div class="mh-job-heading"><strong>${esc(job.title||job.currentFile||tr('download'))}</strong>${badge(job.status)}</div><p>${esc(typeof job.currentFile==='string'?job.currentFile:job.currentFile?.filename||'')}${job.totalBytes?' · '+esc(bytes(job.bytes||0))+' / '+esc(bytes(job.totalBytes)):''}</p>${transfer}${active?`<progress max="100" ${progress===null?'':`value="${progress}"`} aria-label="${esc(job.title||tr('download'))}"></progress>`:''}${job.error?`<p class="mh-error">${esc(typeof job.error==='string'?job.error:job.error.message)}</p>`:''}${job.warning?`<p class="mh-warning">${esc(typeof job.warning==='string'?job.warning:job.warning.message)}</p>`:''}${attention}${completed?`<p class="mh-job-registration">${tr('assetRegistrationHelp')}</p>`:''}${retryHelp}<div class="mh-job-actions">${active?button('cancel-job',job.status==='canceling'?'canceling':'cancel',busy||job.status==='canceling',false,job.id):job.retryable?button('retry-job',resumable?'resumeDownload':'retry',busy,false,job.id):''}${completed?`${needsRestart||needsConnection?`<a class="button" href="#comfy/launcher?environmentId=${esc(encodeURIComponent(environmentId))}">${tr('openLauncher')} ↗</a>`:''}<a class="button" href="#assets/models">${tr('openModelAssets')} ↗</a>`:''}</div></article>`;
    }).join('')}</section>`;
  }
  function paint(preserveLibraryScroll=true){
    if(!host?.isConnected)return;
    const previousList=preserveLibraryScroll?host.querySelector('.mh-bundles'):null,scrollTop=previousList?.scrollTop||0,scrollLeft=previousList?.scrollLeft||0;
    const previousDetail=preserveLibraryScroll?host.querySelector('.mh-detail-body'):null,detailScroll=previousDetail?.dataset.bundleId===selectedId?previousDetail.scrollTop:0;
    const focus=document.activeElement,field=focus?.dataset.hubSearch!==undefined?'[data-hub-search]':focus?.dataset.hubFamily!==undefined?'[data-hub-family]':null,start=focus?.selectionStart,end=focus?.selectionEnd;
    const visible=bundles.filter(bundle=>(!family||bundle.family===family)&&(!query||[bundle.name,bundle.family,catalogText(bundle,'summary'),...(bundle.components||[]).flatMap(item=>[catalogText(item,'label'),...(item.variants||[]).flatMap(v=>[catalogText(v,'label'),v.filename])])].join(' ').toLowerCase().includes(query.toLowerCase())));
    const library=`<div class="mh-filters"><input type="search" data-hub-search aria-label="${tr('search')}" placeholder="${tr('search')}" value="${esc(query)}"><select data-hub-family aria-label="${tr('family')}"><option value="">${tr('allFamilies')}</option>${[...new Set(bundles.map(b=>b.family).filter(Boolean))].sort().map(value=>`<option value="${esc(value)}" ${family===value?'selected':''}>${esc(value)}</option>`).join('')}</select><p class="mh-intro">${tr('intro')}</p>${loading?`<span class="mh-loading" role="status">${tr('loading')}</span>`:''}</div>
      <nav class="mh-bundles" aria-label="${tr('bundles')}">${visible.map(bundle=>`<button type="button" data-model-hub="select" data-value="${esc(bundle.id)}" data-bundle-role="${esc(bundle.role||'')}" aria-pressed="${bundle.id===selectedId}" ${busy?'disabled':''}><span><small class="mh-bundle-family">${esc(bundle.family||'')}</small><strong title="${esc(bundle.name)}">${esc(bundle.name)}</strong>${bundle.role?`<small class="mh-bundle-role">${esc(tr(bundle.role))}</small>`:''}</span>${bundleBadge(bundle)}</button>`).join('')||`<p class="mh-empty">${tr(loading?'loading':'noResults')}</p>`}</nav>`;
    const catalogActions=`<button type="button" class="button mh-header-action" data-model-hub="refresh" ${loading||busy?'disabled':''} aria-label="${esc(tr('refresh'))}" title="${esc(tr('refresh'))}">${icon('rotate-ccw')}</button><a class="button mh-header-action" href="#activity/all?domain=comfy&amp;scope=comfy-model-downloads" aria-label="${esc(tr('activity'))}" title="${esc(tr('activity'))}">${icon('history')}</a>`;
    host.innerHTML=`<section class="mh-hub"><div class="mh-layout" ${catalogPanel.layoutAttributes()}>${catalogPanel.render({id:'mh-library',content:library,actions:catalogActions,className:'mh-library'})}<section class="mh-detail" aria-label="${tr('bundleDetails')}">${detail()}</section></div></section>`;
    catalogPanel.restore(host);
    host.querySelector('[data-hub-locations]')?.addEventListener('toggle',event=>{locationsOpen=event.currentTarget.open;});
    host.querySelector('[data-hub-pinned]')?.addEventListener('toggle',event=>{const details=event.currentTarget,id=details.dataset.hubPinned;details.open?pinnedOpen.add(id):pinnedOpen.delete(id);const actions=details.closest('.mh-detail')?.querySelector('.mh-review-sidebar > .mh-detail-actions');if(actions)actions.hidden=!details.open;});
    if(field){const next=host.querySelector(field);next?.focus();if(start!=null&&next?.setSelectionRange)next.setSelectionRange(start,end);}
    if(previousList){const list=host.querySelector('.mh-bundles');list.scrollTop=scrollTop;list.scrollLeft=scrollLeft;}
    const detailBody=host.querySelector('.mh-detail-body');if(detailBody)detailBody.scrollTop=detailScroll;
  }
  function closeReview(){dialog?.close?.();dialog?.remove();dialog=null;review=null;host?.querySelector('[data-model-hub="review"]')?.focus();}
  function showReview(){
    if(!review||!host?.isConnected)return;dialog=document.createElement('dialog');dialog.className='mh-review';dialog.setAttribute('aria-labelledby','mh-review-title');
    const allExisting=review.files.every(file=>file.status==='existing'),needsConnection=review.files.some(file=>file.configured===false);
    dialog.innerHTML=`<header><div><h2 id="mh-review-title">${tr('reviewTitle')}</h2><p>${esc(selected()?.name||'')}</p></div>${button('close-review','close')}</header><div class="mh-review-body"><p>${tr('reviewExplained')}</p>${allExisting?`<p class="mh-verified-notice" role="status">${tr(needsConnection?'allPresentConnect':'allPresent')}</p>`:''}${(review.warnings||[]).map(warning=>`<p class="mh-warning">${esc(warning)}</p>`).join('')}<div class="mh-review-total"><strong>${tr('downloadSize')}</strong><span>${esc(bytes(review.downloadSize))}</span></div>${review.files.map(file=>`<article><div><strong>${esc(file.filename)}</strong>${badge(file.status==='existing'?'verified':'download')}</div><p>${safeUrl(file.sourceUrl)?`<a href="${esc(safeUrl(file.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(file.repo||tr('officialFile'))} ↗</a>`:esc(file.repo||'')} · ${esc(bytes(file.sizeBytes))}</p><code>${esc(file.destination)}</code>${routingView(file)}<details><summary>${tr('verification')}</summary><p>SHA256 <code>${esc(file.sha256)}</code></p><p>${tr('revision')} <code>${esc(file.revision)}</code></p></details></article>`).join('')}<p>${tr('assetRegistrationHelp')}</p></div><footer>${button('close-review','cancel')}${button('start',allExisting&&needsConnection?'connectExisting':'startDownloads',!review.files.some(file=>file.status==='download')&&!needsConnection,true)}</footer>`;
    dialog.addEventListener('click',event=>{const action=event.target.closest('[data-model-hub]')?.dataset.modelHub;if(action==='close-review'&&!busy)closeReview();if(action==='start')void start();});
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)closeReview();});host.append(dialog);dialog.showModal?.();
  }
  async function refresh(){
    if(!environmentId||loading||busy||dialog||!host?.isConnected)return;const own=epoch;loading=true;error='';errorUrl='';errorCode='';paint();
    try{const data=await api(route('?environmentId='+encodeURIComponent(environmentId)));if(own!==epoch)return;if(!Array.isArray(data?.bundles)||data.bundles.some(bundle=>typeof bundle.id!=='string'||!Array.isArray(bundle.components)))throw new Error(tr('invalidResponse'));bundles=data.bundles;inventory=data.inventory||null;discoveryNote='';jobs=Array.isArray(data.jobs)?data.jobs:jobs;if(!bundles.some(b=>b.id===selectedId))selectedId=target.bundleId||bundles[0]?.id||'';}
    catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}
    finally{if(own===epoch){loading=false;paint();}}
  }
  async function run(action,message=''){if(busy)return;const own=epoch;busy=true;error='';errorUrl='';errorCode='';progressMessage=message;paint();try{await action(own);}catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}finally{if(own===epoch){busy=false;progressMessage='';paint();}}}
  async function checkExisting(browse=false){
    if(busy||loading||dialog||!selected()||invalidSubset())return;
    const bundleId=selectedId,files=selected().components.flatMap(component=>{const item=choice(component);return item.included&&item.variant?[{componentId:component.id,variantId:item.variant.id}]:[];});
    if(!files.length)return;
    discoveryNote='';
    await run(async own=>{
      let folderPath;
      if(browse){folderPath=await pickFolder({initialPath:inventory?.manualFolders?.at(-1)?.path||'',title:tr('chooseExistingFolder'),signal:events?.signal});if(own!==epoch||!folderPath)return;}
      progressMessage='checkingExisting';paint();
      const data=await api(route('/inventory/check'),{environmentId,bundleId,files,...(folderPath?{folderPath}:{})});
      if(own!==epoch)return;
      if(data?.bundle?.id!==bundleId||!Array.isArray(data.bundle.components))throw new Error(tr('invalidResponse'));
      bundles=bundles.map(bundle=>bundle.id===bundleId?data.bundle:bundle);inventory=data.inventory||inventory;
      discoveryNote=tr('checkComplete');
    },browse?'':'checkingExisting');
  }
  async function prepare(){
    if(!selected()||review||loading||invalidSubset()||selected().components.some(component=>{const item=choice(component);return item.included&&item.variant?.status==='outside-paths'&&item.variant.connectionAvailable!==true;}))return;
    const files=selected().components.flatMap(component=>{const item=choice(component);return item.included&&item.variant?[{componentId:component.id,variantId:item.variant.id,...(item.destinationPath?{destinationPath:item.destinationPath}:item.destination?{destinationId:item.destination.id}:{})}]:[];});if(!files.length)return;
    const bundleId=selectedId;await run(async own=>{const data=await api(route('/review'),{environmentId,bundleId,files});if(own!==epoch)return;if(!data?.reviewId||data.environmentId!==environmentId||data.bundleId!==bundleId||!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now()||!Array.isArray(data.files)||data.files.length!==files.length||new Set(data.files.map(file=>file.componentId)).size!==files.length||data.files.some(file=>!files.some(selected=>selected.componentId===file.componentId&&selected.variantId===file.variantId)||!['download','existing'].includes(file.status)||typeof file.destination!=='string'||!file.destination||!/^[a-f0-9]{64}$/i.test(file.sha256)||!/^[a-f0-9]{40}$/i.test(file.revision)||!Number.isSafeInteger(file.sizeBytes)||file.sizeBytes<=0))throw new Error(tr('invalidResponse'));review=data;},'checkingFiles');if(review)showReview();
  }
  async function start(){
    if(busy||!dialog||!review||!review.files.some(file=>file.status==='download'||file.configured===false))return;
    if(Date.parse(review.expiresAt)<=Date.now()){closeReview();error=tr('reviewExpired');paint();return;}
    const own=epoch,reviewId=review.reviewId;busy=true;for(const button of dialog.querySelectorAll('button'))button.disabled=true;
    const connectingOnly=review.files.every(file=>file.status==='existing');
    try{const data=await api(route('/downloads'),{reviewId});if(own!==epoch)return;if(!data.job?.id)throw new Error(tr('invalidResponse'));jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];for(const file of review.files){const selectedKey=review.bundleId+':'+file.componentId,stored=selection.get(selectedKey);if(stored?.variantId===file.variantId&&stored.destinationPath){const rest={...stored};delete rest.destinationPath;selection.set(selectedKey,rest);}}closeReview();toast(tr(connectingOnly?'connectionStarted':'started'));}
    catch(failure){if(own===epoch){closeReview();error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}
    finally{if(own===epoch){busy=false;paint();}}
  }
  async function pollJobs(){
    if(polling||busy||loading||dialog||!host?.isConnected||document.hidden)return;const own=epoch;polling=true;
    try{const data=await api(route('/jobs'));if(own!==epoch)return;const before=jobs.filter(job=>activeStatuses.has(job.status)).map(job=>job.id);jobs=Array.isArray(data.jobs)?data.jobs:jobs;const slot=host.querySelector('[data-hub-jobs]');if(slot)slot.innerHTML=jobView();if(before.some(id=>jobs.some(job=>job.id===id&&!activeStatuses.has(job.status))))void refresh();}
    catch{/* Preserve the last known task until its next successful poll. */}finally{if(own===epoch)polling=false;}
  }
  function unmount(){epoch++;events?.abort();events=null;catalogPanel.dispose();picker.cancel();clearInterval(poll);poll=null;closeReview();host=null;loading=false;busy=false;polling=false;progressMessage='';}
  function useExistingVariant(button){
    if(busy||button.disabled)return;
    const component=selected()?.components.find(item=>item.id===button.dataset.hubExistingVariant);
    const variant=component?.variants.find(item=>item.id===button.dataset.value&&item.status==='verified');
    if(!variant)return;
    selection.set(key(component),{variantId:variant.id,destinationId:'',included:choice(component).included});
    paint();
  }
  async function browseDestination(componentId){
    const component=selected()?.components.find(item=>item.id===componentId);if(!component||busy||loading||dialog)return;
    const item=choice(component);if(!item.variant)return;
    const bundleId=selectedId,variantId=item.variant.id,ownEpoch=epoch;
    await run(async own=>{
      const folderPath=await pickFolder({initialPath:item.destinationPath||item.destination?.path||'',title:tr('chooseDestinationFolder'),signal:events?.signal});
      if(own!==epoch||selectedId!==bundleId||typeof folderPath!=='string'||!folderPath.trim())return;
      const current=selected()?.components.find(entry=>entry.id===componentId),currentChoice=current&&choice(current);if(currentChoice?.variant?.id!==variantId)return;
      selection.set(key(current),{variantId,included:currentChoice.included,destinationPath:folderPath.trim()});
    });
    if(ownEpoch===epoch&&selectedId===bundleId)[...host.querySelectorAll('[data-model-hub="browse-destination"]')].find(button=>button.dataset.value===componentId)?.focus({preventScroll:true});
  }
  function resetDestination(componentId){
    const component=selected()?.components.find(item=>item.id===componentId);if(!component||busy||dialog)return;
    const item=choice(component);if(!item.variant)return;
    selection.set(key(component),{variantId:item.variant.id,destinationId:'',included:item.included});paint();
  }
  function mount(element,{environmentId:id,environment,target:requestedTarget}={}){
    unmount();host=element;target=requestedTarget||readModelHubTarget(globalThis.location?.hash||globalThis.window?.location?.hash||'');const next=id||environment?.id||'';if(environmentId!==next){bundles=[];selection.clear();pinnedOpen.clear();collapsedComponents.clear();initializedComponents.clear();jobs=[];inventory=null;locationsOpen=false;}if(target.bundleId){selectedId=target.bundleId;query='';family='';if(Array.isArray(target.componentIds))for(const key of selection.keys())if(key.startsWith(target.bundleId+':'))selection.delete(key);}environmentId=next;events=new AbortController();error='';errorUrl='';errorCode='';discoveryNote='';
    host.addEventListener('click',event=>{const existing=event.target.closest('[data-hub-existing-variant]');if(existing){useExistingVariant(existing);return;}const target=event.target.closest('[data-model-hub]');if(!target||target.disabled||target.closest('dialog'))return;const action=target.dataset.modelHub,value=target.dataset.value;if(action==='toggle-component')toggleComponent(target);if(action==='select'){selectedId=value;discoveryNote='';paint();}if(action==='refresh')void refresh();if(action==='check-existing')void checkExisting();if(action==='browse-existing')void checkExisting(true);if(action==='browse-destination')void browseDestination(value);if(action==='reset-destination')resetDestination(value);if(action==='review')void prepare();if(['cancel-job','retry-job'].includes(action))void run(async own=>{const data=await api(route('/jobs/'+encodeURIComponent(value)+(action==='cancel-job'?'/cancel':'/retry')),{});if(own===epoch&&data.job)jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];});},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-hub-search]')){query=event.target.value;paint();}},{signal:events.signal});
    host.addEventListener('change',event=>{if(busy)return;const input=event.target;if(input.matches('[data-hub-family]')){family=input.value;paint();return;}const id=input.dataset.hubVariant||input.dataset.hubDestination||input.dataset.hubInclude,component=selected()?.components.find(item=>item.id===id);if(!component)return;const item=choice(component),value={variantId:item.variant?.id,...(item.destinationPath?{destinationPath:item.destinationPath}:{destinationId:item.destination?.id}),included:item.included};if(input.dataset.hubVariant){value.variantId=input.value;value.destinationId='';delete value.destinationPath;}if(input.dataset.hubDestination){value.destinationId=input.value;delete value.destinationPath;}if(input.dataset.hubInclude)value.included=input.checked;selection.set(key(component),value);paint();},{signal:events.signal});
    paint(false);catalogPanel.mount(host,{signal:events.signal});void refresh();poll=setInterval(()=>void pollJobs(),2000);poll?.unref?.();
  }
  return{mount,unmount,refresh,selectBundle(id){selectedId=id;query='';family='';if(host?.isConnected)paint();}};
}
