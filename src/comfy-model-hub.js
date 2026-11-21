import {t,getLocale} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import {createComfyRegionPanel} from './comfy-region-panel.js';
import {modelHubVariantStatus,modelHubDefaultVariant,modelHubBundleFileSummary} from './comfy-model-hub-status.js';
import './locales/comfy-model-hub.js';
import {readModelHubTarget} from './composer-hints.js';

const tr=(key,values)=>t('comfyModelHub.'+key,values);
const uiText=(en,ko)=>getLocale()==='ko'?ko:en;
const catalogText=(record,field)=>record.translations?.[getLocale()]?.[field]??record[field]??'';
const activeStatuses=new Set(['queued','running','canceling']);
const bytes=value=>Number.isFinite(value)&&value>=0?value>=1024**3?(value/1024**3).toFixed(1)+' GiB':value>=1024**2?(value/1024**2).toFixed(1)+' MiB':Math.round(value/1024)+' KiB':tr('sizeUnchecked');
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};

export function createComfyModelHub({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},chooseFolder,folderPicker,getHeaderHost=()=>null,fetcher=(...args)=>fetch(...args)}={}){
  let host=null,events=null,epoch=0,environmentId='',bundles=[],selectedId='',query='',family='',selection=new Map(),jobs=[],loading=false,busy=false,error='',errorUrl='',errorCode='',progressMessage='',dialog=null,review=null,poll=null,polling=false,inventory=null,discoveryNote='',target={};
  let headerActions=null,infoDialog=null,runtimeSetup=null;
  const alignmentModel='qwen3-forced-aligner-0.6b';
  const preparingAlignment=()=>runtimeSetup?.kind==='aligner'&&runtimeSetup.status==='running';
  async function voiceSetupRequest(method='GET'){
    const response=await fetcher('/api/voice/setup',{method,signal:events?.signal,headers:method==='POST'?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{},...(method==='POST'?{body:JSON.stringify({kind:'aligner',modelId:alignmentModel})}:{})}),data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error?.message||tr('invalidResponse')),{code:data.error?.code,statusCode:response.status});return data.setup;
  }
  const pinnedOpen=new Set();
  const collapsedComponents=new Set();
  const initializedComponents=new Set();
  const picker=folderPicker||createFolderPicker({esc});
  const catalogPanel=createComfyRegionPanel({key:'model-hub',label:()=>tr('bundles'),defaultWidth:280,min:220,max:400,maxRatio:.32,collapsible:false});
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
  const bundleBadge=bundle=>{if(bundle.runtimeAvailability){const current=bundle.runtimeAvailability,status=current.ready?'ready':current.modelReady?'runtime-missing':current.status==='unknown'?'unknown':'model-missing';return badge('voice-'+status,'voice-'+status);}const summary=modelHubBundleFileSummary(bundle),label=summary.complete===false?tr(summary.label):summary.count||['fileStatusVerified','fileStatusIncomplete'].includes(summary.label)?tr(summary.label,{count:summary.count}):tr('bundle-'+summary.status),title=summary.complete===false?tr('fileStatusMetadataIncompleteHelp'):tr('fileStatusCoverage',summary.counts);return `<span class="mh-badge" data-status="${esc(summary.status)}" title="${esc(title)}">${esc(label)}</span>`;};
  const bundleListBadge=bundle=>bundleBadge(bundle);
  const variantStatus=modelHubVariantStatus;
  function sources(bundle){return(bundle.sources||[]).map(source=>{const url=safeUrl(source.url);return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(catalogText(source,'label')||source.author||tr('officialSource'))} ↗</a>`:'';}).join('');}
  function locationsView(){
    if(!inventory)return '';
    const folders=Array.isArray(inventory.folders)?inventory.folders:[],manual=Array.isArray(inventory.manualFolders)?inventory.manualFolders:[];
    return `<div class="mh-locations" data-hub-locations><span>${esc(tr('locationCount',{count:new Set(folders.map(item=>item.path)).size}))}${manual.length?' · '+esc(uiText('Additional '+manual.length,'추가 '+manual.length)):''}</span><button type="button" class="mh-info-button" data-model-hub="locations" title="${esc(tr('searchedLocations'))}" aria-label="${esc(tr('searchedLocations'))}">${icon('circle-info')}</button></div>`;
  }
  function closeInfo(){infoDialog?.close?.();infoDialog?.remove();infoDialog=null;}
  function openInfo(kind){
    if(!host?.isConnected||busy||dialog)return;closeInfo();
    const locations=kind==='locations',folders=Array.isArray(inventory?.folders)?inventory.folders:[],manual=Array.isArray(inventory?.manualFolders)?inventory.manualFolders:[],warnings=Array.isArray(inventory?.warnings)?inventory.warnings:[];
    const content=locations?`<p>${tr('locationsHelp')}</p>${inventory?.configSource?`<p>${esc(tr(inventory.configSource==='running'?'runningPaths':'presetPaths'))}${inventory.presetName?' · '+esc(inventory.presetName):''}</p>`:''}<dl>${folders.map(item=>`<div><dt>${esc(item.label||item.role)}</dt><dd><code>${esc(item.path)}</code></dd></div>`).join('')}</dl>${manual.length?`<h4>${tr('manualFolders')}</h4><p>${tr('manualFoldersHelp')}</p>${manual.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${inventory?.extraConfigFiles?.length?`<h4>${tr('extraConfigurations')}</h4>${inventory.extraConfigFiles.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${warnings.map(value=>`<p class="mh-warning">${esc(typeof value==='string'?value:value.message)}</p>`).join('')}<a class="button" href="#comfy/launcher">${tr('openLauncher')}</a>`:`<p>${tr('oneTimeDestinationHelp')}</p>${(selected()?.components||[]).flatMap(component=>{const item=choice(component);return item.included&&item.variant?`<section><h4>${esc(catalogText(component,'label')||component.role)}</h4><code>${esc(item.destinationPath||item.destination?.path||tr('noDestination'))}</code>${routingView(item.destinationPath?{routingRule:'one-time'}:item.destination)}</section>`:[];}).join('')}`;
    infoDialog=document.createElement('dialog');infoDialog.className='mh-info-dialog';infoDialog.setAttribute('aria-labelledby','mh-info-title');infoDialog.innerHTML=`<header><h2 id="mh-info-title">${esc(locations?tr('searchedLocations'):uiText('Save locations','저장 위치'))}</h2><button type="button" class="mh-info-button" aria-label="${esc(tr('close'))}">${icon('x')}</button></header><div class="mh-locations-body">${content}</div>`;host.append(infoDialog);infoDialog.querySelector('button').addEventListener('click',closeInfo);infoDialog.addEventListener('cancel',event=>{event.preventDefault();closeInfo();});infoDialog.showModal();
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
  const {variant,included}=choice(component);if(!variant)return '';
  const name=catalogText(component,'label')||component.role,id='mh-component-'+encodeURIComponent(key(component));
  const voiceFile=variant.runtimePresence?.present===true?variant.runtimePresence:null;
  const outside=variant.status==='outside-paths',url=safeUrl(variant.sourceUrl);
  const selectedAutomatically=selection.get(key(component))?.automatic&&variant.status==='verified'&&variant.id!==component.defaultVariantId;
  return `<article class="mh-component${included?' is-included':''}" data-file-status="${esc(voiceFile?'voice-used':variantStatus(variant))}" data-component-role="${esc(component.role||'')}"><header><input type="checkbox" data-hub-include="${esc(component.id)}" aria-labelledby="${esc(id)}-name ${esc(id)}-required" ${included?'checked':''} ${busy?'disabled':''}><strong id="${esc(id)}-name">${esc(name)}</strong><small id="${esc(id)}-required" class="mh-requirement">${esc(tr(component.required===false?'optional':'required'))}</small><code class="mh-role">${esc(component.role||'')}</code>${voiceFile?badge('voice-used','voiceUsedFile'):''}</header>
    <div class="mh-variant-options" role="radiogroup" aria-label="${esc(name+' · '+tr('variant'))}">${component.variants.map(item=>{
      const checked=item.id===variant.id,label=catalogText(item,'label')||item.id;
      const existingPath=item.status==='outside-paths'?(item.matches||[]).find(match=>match.match==='sha256'&&match.configured===false)?.path:'';
      return `<label class="mh-variant-row${checked?' is-selected':''}"><input type="radio" name="${esc(id)}-variant" data-hub-variant="${esc(component.id)}" value="${esc(item.id)}" ${checked?'checked':''} ${busy?'disabled':''}><span class="mh-variant-name"><strong title="${esc(item.filename)}">${esc(item.filename)}</strong><small title="${esc(existingPath||label)}">${esc(label)}${item.id===component.defaultVariantId?' · '+esc(uiText('Default preset','기본 프리셋')):''}${existingPath?' · '+esc(existingPath):''}</small></span><span class="mh-variant-size">${esc(bytes(item.sizeBytes))}</span><span class="mh-variant-status">${badge(variantStatus(item))}</span></label>`;
    }).join('')}</div>
    ${selectedAutomatically?`<p class="mh-selection-note">${tr('existingVariantSelected')}</p>`:''}
    ${voiceFile?`<p class="mh-path mh-voice-file"><span>${tr('voiceUsedFile')}</span><code>${esc(voiceFile.path)}</code></p><div class="mh-pinned-status"><span>${tr('voicePinnedFile')}</span>${badge(variantStatus(variant))}</div>`:''}
    ${outside?`<div class="mh-outside-notice"><span>${tr(variant.connectionAvailable===true?'outsideConnectHelp':'outsideHelp')}</span>${variant.connectionAvailable===true?`<button type="button" class="button" data-model-hub="connect-component" data-value="${esc(component.id)}" ${busy||loading?'disabled':''}>${esc(uiText('Connect folder','폴더 연결'))}</button>`:`<a class="button" href="#comfy/launcher">${tr('openLauncher')}</a>`}</div>`:''}
    <footer><details class="mh-file-evidence"><summary title="${esc(uiText('File details & sources','파일 정보 · 출처'))}">${icon('circle-info')}<span class="mh-evidence-label">${esc(uiText('File details & sources','파일 정보 · 출처'))}</span></summary><div class="mh-file-evidence-body">${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>`:''}${variant.repo?`<p>${esc(variant.repo)}</p>`:''}${variant.matches?.length?matchesView(variant):(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr(variant.status==='verified'?'verifiedHelp':variant.status==='conflict'?'matchMismatch':'presentHelp')}</span>${variant.installedPaths.map(path=>`<code>${esc(typeof path==='string'?path:path.path)}</code>`).join('')}</p>`:`<p class="mh-path">${tr('localFile')}: ${esc(tr(variantStatus(variant)))}</p>`}${!voiceFile&&variant.status==='present'?`<p>${tr('presentHelp')}</p>`:''}${variant.status==='conflict'?`<p class="mh-warning">${tr('conflictHelp')}</p>`:''}${variant.candidateCount>0?`<p>${esc(tr('candidateHelp',{count:variant.candidateCount}))}</p>`:''}${['gated','unavailable'].includes(variant.remoteStatus)?`<p class="mh-warning">${esc(tr(variant.remoteStatus))}${variant.remoteReason?' · '+esc(variant.remoteReason):''}</p><p>${tr('sourceStatusHelp')}</p>`:''}${variant.presetCompatible===false?`<p class="mh-variant-note mh-warning">${tr('manualVariant')}</p>`:''}${variant.note?`<p class="mh-source-note">${esc(catalogText(variant,'note'))}</p>`:''}</div></details></footer></article>`;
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
    if(bundle.id===alignmentModel){
      const title=tr(current.ready?'alignmentReadyTitle':current.modelReady?'alignmentRuntimeNeeded':'alignmentModelNeeded');
      return `<section class="mh-voice-availability" data-hub-voice-availability><div><strong>${esc(title)}</strong><p>${esc(tr('alignmentRuntimeHelp'))}</p></div>${!current.modelReady?`<p class="mh-warning">${esc(tr('alignmentModelHelp'))}</p>`:''}${runtimeSetup?.kind==='aligner'?`<p role="status">${esc(preparingAlignment()?runtimeSetup.message||tr('alignmentRuntimePreparing'):runtimeSetup.status==='complete'?tr('alignmentRuntimeComplete'):runtimeSetup.error||'')}</p>`:''}${current.runtimeReady!==true?`<div class="mh-discovery-actions"><button type="button" class="button" data-model-hub="prepare-alignment-runtime" title="${esc(tr('alignmentRuntimeConsent'))}"${busy||loading||preparingAlignment()?' disabled':''}>${esc(tr(preparingAlignment()?'alignmentRuntimePreparing':'alignmentRuntimePrepare'))}</button>${errorCode==='voice-comfy-python-required'||runtimeSetup?.errorCode==='voice-comfy-python-required'?`<a class="button" href="#comfy/launcher?returnTo=director%2Fmusic-video">${esc(tr('openLauncher'))}</a>`:''}</div>`:''}</section>`;
    }
    return `<section class="mh-voice-availability" data-hub-voice-availability><div><strong>${esc(tr(current.ready?'voiceReadyTitle':current.modelReady?'voiceRuntimeNeeded':current.status==='unknown'?'voiceInspectTitle':'voiceModelNeeded'))}</strong><p>${esc(tr('voiceScopeHelp'))}</p></div>${current.modelReady?`<dl><dt>${tr('voiceModelFolder')}</dt><dd><code>${esc(current.modelPath)}</code></dd>${sourceName?`<dt>${tr('voiceEnvironment')}</dt><dd>${esc(sourceName)}</dd>`:''}</dl>`:''}${!current.ready?`<p class="mh-warning">${esc(tr(current.modelReady?'voiceRuntimeHelp':current.status==='unknown'?'voiceInspectUnknown':'voiceModelHelp'))}</p>`:`<p class="mh-voice-ready-help">${tr('voiceNoDownload')}</p>`}</section>`;
  }
  function selectionSummary(bundle,actions){
  const included=(bundle.components||[]).map(component=>({component,...choice(component)})).filter(row=>row.included&&row.variant);
  const pending=included.filter(row=>!['verified','outside-paths'].includes(row.variant.status));
  const connecting=included.filter(row=>row.variant.status==='outside-paths');
  const known=pending.every(row=>Number.isSafeInteger(row.variant.sizeBytes)&&row.variant.sizeBytes>=0),size=pending.reduce((sum,row)=>sum+(Number.isSafeInteger(row.variant.sizeBytes)?row.variant.sizeBytes:0),0);
  const destinations=included.filter(row=>!['present','verified'].includes(row.variant.status)&&(row.variant.status!=='outside-paths'||row.variant.connectionAvailable===true));
  return `<aside class="mh-review-sidebar" data-bundle-id="${esc(bundle.id)}" aria-label="${esc(uiText('Download review','다운로드 검토'))}"><div class="mh-review-scroll"><section class="mh-size-summary" title="${esc(uiText('Selected files estimate; review confirms exact transfers.','선택한 파일의 예상 용량이며 검토 시 실제 받을 파일을 확인해요.'))}"><div class="mh-review-size"><strong>${esc(tr('downloadSize'))}</strong><span>${esc(known?bytes(size):uiText('Check at review','검토 시 확인'))}</span><small>${pending.length} ${esc(uiText('files','개 파일'))}${connecting.length?' · '+connecting.length+' '+esc(uiText('folder connections','개 폴더 연결')):''}</small></div></section>
    <section class="mh-destinations"><header><h3>${esc(uiText('Save location','저장 위치'))}</h3><button type="button" class="mh-info-button" data-model-hub="destination-details" title="${esc(uiText('Save location details','저장 위치 상세'))}" aria-label="${esc(uiText('Save location details','저장 위치 상세'))}">${icon('circle-info')}</button></header>${destinations.map(({component,variant,destination,destinationPath})=>`<div class="mh-destination"><div class="mh-destination-controls"><span class="mh-destination-role" title="${esc((catalogText(component,'label')||component.id)+(component.role?' · '+component.role:''))}">${esc(catalogText(component,'label')||component.role||component.id)}</span>${destinationPath?`<code class="mh-destination-path" data-hub-destination-path="${esc(component.id)}" title="${esc(destinationPath)}">${esc(destinationPath)}</code>`:variant.destinations?.length?`<select data-hub-destination="${esc(component.id)}" title="${esc(destination?.path||'')}" aria-label="${esc((catalogText(component,'label')||component.role)+' · '+tr('destination'))}" ${busy?'disabled':''}>${variant.destinations.map(item=>`<option value="${esc(item.id)}" ${item.id===destination?.id?'selected':''}>${esc(item.path)}</option>`).join('')}</select>`:`<small class="mh-warning">${tr('noDestination')}</small>`}</div><div class="mh-destination-actions"><button type="button" class="button" data-model-hub="reset-destination" data-value="${esc(component.id)}" aria-pressed="${!destinationPath}" ${busy?'disabled':''}>${esc(uiText('Default folder','기본 폴더'))}</button><button type="button" class="button" data-model-hub="browse-destination" data-value="${esc(component.id)}" title="${esc(tr('oneTimeDestinationHelp'))}" ${busy?'disabled':''}>${esc(uiText('Choose folder…','폴더 선택…'))}</button></div>${destination?.configured===false&&!destinationPath?`<small class="mh-warning mh-connection-help" title="${esc(tr('loaderConnectionHelp'))}">${esc(uiText('Folder connection required','폴더 연결 필요'))}</small>`:''}</div>`).join('')||`<p class="mh-muted">${esc(uiText('No files to download.','받을 파일이 없어요.'))}</p>`}${destinations.length?`<small class="mh-destination-help" title="${esc(tr('oneTimeDestinationHelp'))}">${esc(uiText('Matching files are kept. Interrupted downloads can resume.','동일한 파일은 유지하며, 중단된 다운로드는 이어받을 수 있어요.'))}</small>`:''}</section>
    <section class="mh-discovery"><h3>${tr('alreadyHaveFiles')}</h3><p>${esc(uiText('Find matching files by SHA256, even when renamed.','이름이 달라도 SHA256으로 찾아요.'))}</p>${locationsView()}<div class="mh-discovery-actions">${button('check-existing','checkExisting',busy||loading||!included.length)}${button('browse-existing','browseExisting',busy||loading||!included.length)}</div>${discoveryNote?`<p class="mh-discovery-note" role="status">${esc(discoveryNote)}</p>`:''}</section><div data-hub-jobs>${jobView()}</div></div>
    <section class="mh-readiness-steps"><div class="mh-readiness-flow"><span data-stage="files" data-pending="${pending.length>0||connecting.length>0}" title="${included.filter(row=>row.variant.status==='verified').length}/${included.length} ${esc(uiText('verified','검증됨'))}">${esc(!included.length?uiText('No files selected','선택한 파일 없음'):pending.length?uiText('Download '+pending.length+' left','다운로드 '+pending.length+' 남음'):connecting.length?uiText('Connect '+connecting.length+' folders','폴더 연결 '+connecting.length+'개'):uiText('Files verified','파일 확인됨'))}</span>${icon('chevron-right')}<span title="${esc(uiText('Checked after registration','등록 후 확인'))}">${esc(uiText('Library sync','라이브러리 동기화'))}</span>${icon('chevron-right')}<span title="${esc(bundle.runtimeAvailability?.ready===true?uiText('Ready','준비됨'):uiText('Separate check needed','별도 확인 필요'))}">${esc(uiText('Generation','생성 준비'))}</span></div><p>${esc(uiText('Downloads, library registration and generation readiness are checked separately.','다운로드 · 라이브러리 등록 · 생성 준비는 각각 확인해요.'))}</p></section>${actions}</aside>`;
}
  function detail(){
  const bundle=selected();if(!bundle)return `<div class="mh-detail-main"><header class="mh-detail-heading"><h2>${tr('bundleDetails')}</h2></header><div class="mh-detail-body" data-bundle-id=""><p class="mh-empty">${tr('chooseBundle')}</p></div></div><aside class="mh-review-sidebar"><div class="mh-review-scroll"><div data-hub-jobs>${jobView()}</div></div></aside>`;
  const included=(bundle.components||[]).map(choice).filter(item=>item.included&&item.variant),outside=included.some(item=>item.variant.status==='outside-paths'&&item.variant.connectionAvailable!==true),canReview=!invalidSubset()&&included.length>0&&!outside&&included.every(item=>!!(item.destinationPath||item.destination));
  const required=(bundle.components||[]).filter(component=>component.required!==false),ready=required.filter(component=>choice(component).variant?.status==='verified').length;
  const installedVoice=bundle.runtimeAvailability?.modelReady===true;
    const pending=included.filter(item=>!['verified','outside-paths'].includes(item.variant.status)),size=pending.reduce((sum,item)=>sum+(Number.isSafeInteger(item.variant.sizeBytes)?item.variant.sizeBytes:0),0),known=pending.every(item=>Number.isSafeInteger(item.variant.sizeBytes)&&item.variant.sizeBytes>=0);
    const reviewLabel=pending.length?uiText('Review & download','검토하고 받기')+(known?' · '+bytes(size):''):included.some(item=>item.variant.status==='outside-paths')?uiText('Review folder connections','폴더 연결 검토'):uiText('Review files','파일 검토');
    const actions=`<footer class="mh-detail-actions" ${installedVoice&&!pinnedOpen.has(bundle.id)?'hidden':''}>${outside?`<p>${tr('outsideReviewHelp')}</p>`:''}<button type="button" class="button primary" data-model-hub="review" ${busy||loading||!canReview?'disabled':''}>${esc(reviewLabel)}</button><small>${esc(uiText('Review files, source revisions and destinations before starting.','시작 전에 받을 파일 · 배포 버전 · 저장 위치를 확인해요.'))}</small></footer>`;
  const files=`<div class="mh-components">${(bundle.components||[]).map(componentView).join('')}</div>`;
  return `<div class="mh-detail-main"><header class="mh-detail-heading"><div class="mh-bundle-progress" style="--mh-ready:${required.length?Math.round(ready/required.length*100):0}%" role="img" aria-label="${esc(uiText('Required files verified','필수 파일 검증'))} ${ready}/${required.length}"><span>${ready}/${required.length}</span></div><div class="mh-title-copy"><div><h2>${esc(bundle.name)}</h2>${bundleBadge(bundle)}</div><p class="mh-summary">${esc(catalogText(bundle,'summary'))}</p></div><div class="mh-title-actions"><details class="mh-source-links"><summary>${tr('officialSources')}</summary><div>${sources(bundle)}${bundle.dependencies?.length?`<div class="mh-dependencies">${bundle.dependencies.map(item=>`<p>${esc(typeof item==='string'?item:catalogText(item,'label')||item.name||item.message||'')}${safeUrl(item?.url)?` <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>`:''}</p>`).join('')}</div>`:''}</div></details><button type="button" class="button mh-refresh" data-model-hub="refresh" ${busy||loading?'disabled':''}>${esc(tr('refresh'))}</button></div></header><div class="mh-detail-body" data-bundle-id="${esc(bundle.id)}">${voiceAvailabilityView(bundle)}${installedVoice?`<details class="mh-pinned-files" data-hub-pinned="${esc(bundle.id)}" ${pinnedOpen.has(bundle.id)?'open':''}><summary>${tr('voicePinnedDetails')}</summary><p>${tr('voicePinnedHelp')}</p>${files}</details>`:files}</div></div>${selectionSummary(bundle,actions)}`;
}
  function statusView(){
    const origins={'assets/models':['Model library','모델 라이브러리'],'composer/image':['Image composer','이미지 만들기'],'edit/image':['Image editor','이미지 편집'],'edit/video':['Video editor','영상 편집'],'composer/motion':['Motion','동작 따라하기'],'composer/video':['Video composer','영상 만들기'],'composer/music':['Music composer','음악 만들기'],'composer/voice':['Voice','음성 만들기'],'composer/prompt':['Prompt composer','프롬프트 만들기'],'composer/music-video':['Music Video','뮤직비디오'],'director/music-video':['Music Video','뮤직비디오'],'composer/radio':['Radio Drama','라디오 드라마'],'director/radio':['Radio Drama','라디오 드라마'],'comfy/workspace':['Workflow workspace','워크플로 작업 공간'],'comfy/launcher':['Launcher','실행 환경']};
    const origin=origins[target.returnTo];
    return `${target.returnTo?`<div class="mh-return"><a class="button" data-hub-return href="#${esc(target.returnTo)}">${esc(tr('returnToWork'))}</a><p>${origin?`<strong>${esc(uiText(...origin))}</strong> · `:''}${esc(tr('returnToWorkHelp'))}</p></div>`:''}${target.bundleId&&!loading&&!selected()?`<p class="mh-warning" role="status">${esc(tr('targetBundleUnavailable',{bundle:target.bundleId}))}</p>`:''}${!loading&&invalidSubset()?`<p class="mh-warning" role="alert">${esc(tr('targetComponentsUnavailable'))}</p>`:''}${progressMessage?`<p class="mh-checking" role="status">${esc(tr(progressMessage))}</p>`:''}${error?`<div class="mh-error" role="alert">${esc(error)}${errorCode==='existing-outside-model-paths'?` <a href="#comfy/launcher">${tr('openLauncher')} ↗</a>`:''}${errorUrl?` <a href="${esc(errorUrl)}" target="_blank" rel="noopener noreferrer">${tr('officialSource')} ↗</a>`:''}</div>`:''}`;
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
    const previousReview=preserveLibraryScroll?host.querySelector('.mh-review-sidebar'):null,reviewScroll=previousReview?.dataset.bundleId===selectedId?previousReview.querySelector('.mh-review-scroll')?.scrollTop||0:0;
    const focus=document.activeElement,field=focus?.dataset.hubSearch!==undefined?'[data-hub-search]':focus?.dataset.hubFamily!==undefined?'[data-hub-family]':null,start=focus?.selectionStart,end=focus?.selectionEnd;
    const control=focus&&host.contains(focus)?['hubVariant','hubDestination','hubInclude'].find(key=>focus.dataset[key]!==undefined):null;
    const visible=bundles.filter(bundle=>(!family||bundle.family===family)&&(!query||[bundle.name,bundle.family,catalogText(bundle,'summary'),...(bundle.components||[]).flatMap(item=>[catalogText(item,'label'),...(item.variants||[]).flatMap(v=>[catalogText(v,'label'),v.filename])])].join(' ').toLowerCase().includes(query.toLowerCase())));
    const roles=['generation','videoGeneration','motionTransfer','upscale','musicGeneration','soundGeneration','speechGeneration','speechRecognition','dependency',...new Set(visible.map(bundle=>bundle.role||'dependency'))];
    const orderedRoles=[...new Set(roles)].filter(role=>visible.some(bundle=>(bundle.role||'dependency')===role));
    const library=`<div class="mh-filters"><label class="mh-search">${icon('search')}<input type="search" data-hub-search aria-label="${tr('search')}" placeholder="${tr('search')}" value="${esc(query)}"></label><select data-hub-family aria-label="${tr('family')}"><option value="">${tr('allFamilies')}</option>${[...new Set(bundles.map(b=>b.family).filter(Boolean))].sort().map(value=>`<option value="${esc(value)}" ${family===value?'selected':''}>${esc(value)}</option>`).join('')}</select>${loading?`<span class="mh-loading" role="status">${tr('loading')}</span>`:''}</div><nav class="mh-bundles" aria-label="${tr('bundles')}">${orderedRoles.map(role=>`<section class="mh-bundle-group"><header><h3>${esc(tr(role))}</h3><span>${visible.filter(bundle=>(bundle.role||'dependency')===role).length}</span></header>${visible.filter(bundle=>(bundle.role||'dependency')===role).map(bundle=>`<button type="button" data-model-hub="select" data-value="${esc(bundle.id)}" data-bundle-role="${esc(bundle.role||'')}" aria-pressed="${bundle.id===selectedId}" ${busy?'disabled':''}><strong title="${esc(bundle.name)}">${esc(bundle.name)}</strong>${bundleListBadge(bundle)}</button>`).join('')}</section>`).join('')||`<p class="mh-empty">${tr(loading?'loading':'noResults')}</p>`}</nav><p class="mh-library-note mh-availability-help">${tr('availabilityHelp')}</p>`;
    host.innerHTML=`<section class="mh-hub">${statusView()}<div class="mh-layout" ${catalogPanel.layoutAttributes()}>${catalogPanel.render({id:'mh-library',content:library,heading:false,className:'mh-library'})}<section class="mh-detail" aria-label="${tr('bundleDetails')}">${detail()}</section></div></section>`;
    catalogPanel.restore(host);
    host.querySelector('[data-hub-pinned]')?.addEventListener('toggle',event=>{const details=event.currentTarget,id=details.dataset.hubPinned;details.open?pinnedOpen.add(id):pinnedOpen.delete(id);const actions=details.closest('.mh-detail')?.querySelector('.mh-review-sidebar > .mh-detail-actions');if(actions)actions.hidden=!details.open;});
    if(field){const next=host.querySelector(field);next?.focus();if(start!=null&&next?.setSelectionRange)next.setSelectionRange(start,end);}
    if(control){const next=[...host.querySelectorAll('[data-hub-variant], [data-hub-destination], [data-hub-include]')].find(node=>node.dataset[control]===focus.dataset[control]&&(control!=='hubVariant'||node.value===focus.value));next?.focus({preventScroll:true});}
    if(previousList){const list=host.querySelector('.mh-bundles');list.scrollTop=scrollTop;list.scrollLeft=scrollLeft;}
    const detailBody=host.querySelector('.mh-detail-body');if(detailBody)detailBody.scrollTop=detailScroll;
    const reviewBody=host.querySelector('.mh-review-scroll');if(reviewBody)reviewBody.scrollTop=reviewScroll;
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
    if(!environmentId||loading||busy||dialog||infoDialog||!host?.isConnected)return;const own=epoch;loading=true;error='';errorUrl='';errorCode='';paint();
    try{const data=await api(route('?environmentId='+encodeURIComponent(environmentId)));if(own!==epoch)return;if(!Array.isArray(data?.bundles)||data.bundles.some(bundle=>typeof bundle.id!=='string'||!Array.isArray(bundle.components)))throw new Error(tr('invalidResponse'));bundles=data.bundles;inventory=data.inventory||null;discoveryNote='';jobs=Array.isArray(data.jobs)?data.jobs:jobs;if(!bundles.some(b=>b.id===selectedId))selectedId=target.bundleId||bundles[0]?.id||'';}
    catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}
    finally{if(own===epoch){loading=false;paint();}}
  }
  async function run(action,message=''){if(busy)return;const own=epoch;busy=true;error='';errorUrl='';errorCode='';progressMessage=message;paint();try{await action(own);}catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}finally{if(own===epoch){busy=false;progressMessage='';paint();}}}
  async function prepareAlignmentRuntime(){
    if(busy||loading||dialog||selectedId!==alignmentModel||selected()?.runtimeAvailability?.runtimeReady===true||preparingAlignment())return;
    await run(async own=>{
      let setup=await voiceSetupRequest();if(own!==epoch)return;
      if(setup?.status==='running'){
        if(setup.kind!=='aligner'||setup.settings?.modelId!==alignmentModel)throw new Error(tr('alignmentRuntimeOccupied'));
      }else setup=await voiceSetupRequest('POST');
      if(own!==epoch)return;
      if(!setup?.id||setup.kind!=='aligner'||setup.settings?.modelId!==alignmentModel||!['running','complete','failed','cancelled'].includes(setup.status))throw new Error(tr('invalidResponse'));
      runtimeSetup=setup;
      if(setup.status==='failed')throw Object.assign(new Error(setup.error||tr('alignmentRuntimeFailed')),{code:setup.errorCode});
    });
    if(runtimeSetup?.status==='complete')await refresh();
  }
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
  async function prepare(componentId=''){
    const requested=componentId?selected()?.components.find(component=>component.id===componentId):null;
    if(componentId&&(!requested||choice(requested).variant?.status!=='outside-paths'||choice(requested).variant.connectionAvailable!==true))return;
    const components=requested?[requested]:selected()?.components||[];
    if(!selected()||review||loading||invalidSubset()||components.some(component=>{const item=choice(component);return (requested||item.included)&&item.variant?.status==='outside-paths'&&item.variant.connectionAvailable!==true;}))return;
    const files=components.flatMap(component=>{const item=choice(component);return (requested||item.included)&&item.variant?[{componentId:component.id,variantId:item.variant.id,...(item.destinationPath?{destinationPath:item.destinationPath}:item.destination?{destinationId:item.destination.id}:{})}]:[];});if(!files.length)return;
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
    if(polling||busy||loading||dialog||infoDialog||!host?.isConnected||document.hidden)return;const own=epoch;polling=true;
    try{if(preparingAlignment()){
        const setup=await voiceSetupRequest();if(own!==epoch)return;
        if(setup?.id!==runtimeSetup.id){runtimeSetup=null;await refresh();}
        else{runtimeSetup=setup;if(setup.status==='complete')await refresh();else{if(setup.status==='failed'){error=setup.error||tr('alignmentRuntimeFailed');errorCode=setup.errorCode||'';}paint();}}
      }
      const data=await api(route('/jobs'));if(own!==epoch)return;const before=jobs.filter(job=>activeStatuses.has(job.status)).map(job=>job.id);jobs=Array.isArray(data.jobs)?data.jobs:jobs;const slot=host.querySelector('[data-hub-jobs]');if(slot)slot.innerHTML=jobView();if(before.some(id=>jobs.some(job=>job.id===id&&!activeStatuses.has(job.status))))void refresh();}
    catch{/* Preserve the last known task until its next successful poll. */}finally{if(own===epoch)polling=false;}
  }
  function unmount(){epoch++;events?.abort();events=null;headerActions?.remove();headerActions=null;catalogPanel.dispose();picker.cancel();clearInterval(poll);poll=null;closeReview();closeInfo();host=null;loading=false;busy=false;polling=false;progressMessage='';runtimeSetup=null;}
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
    unmount();host=element;target=requestedTarget||readModelHubTarget(globalThis.location?.hash||globalThis.window?.location?.hash||'');const next=id||environment?.id||'';if(environmentId!==next){bundles=[];selection.clear();pinnedOpen.clear();collapsedComponents.clear();initializedComponents.clear();jobs=[];inventory=null;}if(target.bundleId){selectedId=target.bundleId;query='';family='';if(Array.isArray(target.componentIds))for(const key of selection.keys())if(key.startsWith(target.bundleId+':'))selection.delete(key);}environmentId=next;events=new AbortController();error='';errorUrl='';errorCode='';discoveryNote='';
    host.addEventListener('click',event=>{const existing=event.target.closest('[data-hub-existing-variant]');if(existing){useExistingVariant(existing);return;}const target=event.target.closest('[data-model-hub]');if(!target||target.disabled||target.closest('dialog'))return;const action=target.dataset.modelHub,value=target.dataset.value;if(action==='toggle-component')toggleComponent(target);if(action==='select'){selectedId=value;discoveryNote='';paint();}if(action==='locations'||action==='destination-details')openInfo(action);if(action==='refresh')void refresh();if(action==='check-existing')void checkExisting();if(action==='browse-existing')void checkExisting(true);if(action==='browse-destination')void browseDestination(value);if(action==='reset-destination')resetDestination(value);if(action==='review')void prepare();if(action==='connect-component')void prepare(value);if(['cancel-job','retry-job'].includes(action))void run(async own=>{const data=await api(route('/jobs/'+encodeURIComponent(value)+(action==='cancel-job'?'/cancel':'/retry')),{});if(own===epoch&&data.job)jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];});},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-hub-search]')){query=event.target.value;paint();}},{signal:events.signal});
    host.addEventListener('change',event=>{if(busy)return;const input=event.target;if(input.matches('[data-hub-family]')){family=input.value;paint();return;}const id=input.dataset.hubVariant||input.dataset.hubDestination||input.dataset.hubInclude,component=selected()?.components.find(item=>item.id===id);if(!component)return;const item=choice(component),value={variantId:item.variant?.id,...(item.destinationPath?{destinationPath:item.destinationPath}:{destinationId:item.destination?.id}),included:item.included};if(input.dataset.hubVariant){value.variantId=input.value;value.destinationId='';delete value.destinationPath;}if(input.dataset.hubDestination){value.destinationId=input.value;delete value.destinationPath;}if(input.dataset.hubInclude)value.included=input.checked;selection.set(key(component),value);paint();},{signal:events.signal});
    const header=getHeaderHost();if(header){headerActions=document.createElement('div');headerActions.className='mh-header-actions';headerActions.innerHTML=`<a href="#activity/all?domain=comfy&amp;scope=comfy-model-downloads" title="${esc(tr('activity'))}" aria-label="${esc(tr('activity'))}">${icon('history')}</a><a href="#settings/downloads" title="${esc(tr('downloadSettings'))}" aria-label="${esc(tr('downloadSettings'))}">${icon('settings-2')}</a>`;header.append(headerActions);}
    host.addEventListener('click',event=>{const button=event.target.closest('[data-model-hub="prepare-alignment-runtime"]');if(button&&!button.disabled&&!button.closest('dialog'))void prepareAlignmentRuntime();},{signal:events.signal});
    paint(false);catalogPanel.mount(host,{signal:events.signal});void refresh();poll=setInterval(()=>void pollJobs(),2000);poll?.unref?.();
  }
  return{mount,unmount,refresh,selectBundle(id){selectedId=id;query='';family='';if(host?.isConnected)paint();}};
}
