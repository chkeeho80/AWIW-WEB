import {t,getLocale} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import {enhanceChoicePickers} from './choice-picker.js';
import {modelHubVariantStatus,modelHubDefaultVariant,modelHubBundleFileSummary} from './comfy-model-hub-status.js';
import './locales/comfy-model-hub.js';
import {readModelHubTarget} from './composer-hints.js';

const tr=(key,values)=>t('comfyModelHub.'+key,values);
const uiText=(en,ko)=>getLocale()==='ko'?ko:en;
const catalogText=(record,field)=>record.translations?.[getLocale()]?.[field]??record[field]??'';
const activeStatuses=new Set(['queued','running','canceling']);
const bytes=value=>Number.isFinite(value)&&value>=0?value>=1024**3?(value/1024**3).toFixed(1)+' GiB':value>=1024**2?(value/1024**2).toFixed(1)+' MiB':Math.round(value/1024)+' KiB':tr('sizeUnchecked');
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};

export function createComfyModelHub({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},chooseFolder,folderPicker,fetcher=(...args)=>fetch(...args)}={}){
  let host=null,events=null,epoch=0,environmentId='',bundles=[],selectedId='',query='',family='',selection=new Map(),jobs=[],loading=false,busy=false,error='',errorUrl='',errorCode='',progressMessage='',dialog=null,review=null,poll=null,polling=false,inventory=null,discoveryNote='',target={};
  let infoDialog=null,runtimeSetup=null,onlyNeeded=false,direction=0,environments=[],selectEnvironment=null,environmentName='',envOpen=false,choicePickers=null,wheelAt=0;
  const openFolds=new Set();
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
    return `<div class="mh-locations" data-hub-locations><button type="button" class="mh-info-button" data-model-hub="locations" title="${esc(tr('searchedLocations'))}">${esc(tr('locationCount',{count:new Set(folders.map(item=>item.path)).size}))}${manual.length?' · '+esc(uiText('Additional '+manual.length,'추가 '+manual.length)):''}</button></div>`;
  }
  function closeInfo(){infoDialog?.close?.();infoDialog?.remove();infoDialog=null;}
  function openInfo(kind){
    if(!host?.isConnected||busy||dialog)return;closeInfo();
    const locations=kind==='locations',folders=Array.isArray(inventory?.folders)?inventory.folders:[],manual=Array.isArray(inventory?.manualFolders)?inventory.manualFolders:[],warnings=Array.isArray(inventory?.warnings)?inventory.warnings:[];
    const content=locations?`<p>${tr('locationsHelp')}</p>${inventory?.configSource?`<p>${esc(tr(inventory.configSource==='running'?'runningPaths':'presetPaths'))}${inventory.presetName?' · '+esc(inventory.presetName):''}</p>`:''}<dl>${[...new Set(folders.map(item=>item.label||item.role))].map(name=>{const rows=folders.filter(item=>(item.label||item.role)===name);return `<div><dt>${esc(name)} <small>${rows.length}</small></dt><dd>${rows.map(item=>`<code>${esc(item.path)}</code>`).join('')}</dd></div>`;}).join('')}</dl>${manual.length?`<h4>${tr('manualFolders')}</h4><p>${tr('manualFoldersHelp')}</p>${manual.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${inventory?.extraConfigFiles?.length?`<h4>${tr('extraConfigurations')}</h4>${inventory.extraConfigFiles.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${warnings.map(value=>`<p class="mh-warning">${esc(typeof value==='string'?value:value.message)}</p>`).join('')}<a class="button" href="#comfy/launcher">${tr('openLauncher')}</a>`:`<p>${tr('oneTimeDestinationHelp')}</p>${(selected()?.components||[]).flatMap(component=>{const item=choice(component);return item.included&&item.variant?`<section><h4>${esc(catalogText(component,'label')||component.role)}</h4><code>${esc(item.destinationPath||item.destination?.path||tr('noDestination'))}</code>${routingView(item.destinationPath?{routingRule:'one-time'}:item.destination)}</section>`:[];}).join('')}`;
    infoDialog=document.createElement('dialog');infoDialog.className='mh-info-dialog';infoDialog.setAttribute('aria-labelledby','mh-info-title');infoDialog.innerHTML=`<header><h2 id="mh-info-title">${esc(locations?tr('searchedLocations'):uiText('Save locations','저장 위치'))}</h2><button type="button" class="mh-info-button mhx-rv-close" aria-label="${esc(tr('close'))}" title="${esc(tr('close'))}">✕</button></header><div class="mh-locations-body">${content}</div>`;host.append(infoDialog);infoDialog.querySelector('button').addEventListener('click',closeInfo);infoDialog.addEventListener('cancel',event=>{event.preventDefault();closeInfo();});infoDialog.showModal();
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
  function voiceAvailabilityView(bundle){
    const current=bundle.runtimeAvailability;if(!current)return '';
    const sourceName=current.environmentName||(current.inSelectedEnvironment?current.selectedEnvironmentName:'');
    if(bundle.id===alignmentModel){
      const title=tr(current.ready?'alignmentReadyTitle':current.modelReady?'alignmentRuntimeNeeded':'alignmentModelNeeded');
      return `<section class="mh-voice-availability" data-hub-voice-availability><div><strong>${esc(title)}</strong><p>${esc(tr('alignmentRuntimeHelp'))}</p></div>${!current.modelReady?`<p class="mh-warning">${esc(tr('alignmentModelHelp'))}</p>`:''}${runtimeSetup?.kind==='aligner'?`<p role="status">${esc(preparingAlignment()?runtimeSetup.message||tr('alignmentRuntimePreparing'):runtimeSetup.status==='complete'?tr('alignmentRuntimeComplete'):runtimeSetup.error||'')}</p>`:''}${current.runtimeReady!==true?`<div class="mh-discovery-actions"><button type="button" class="button" data-model-hub="prepare-alignment-runtime" title="${esc(tr('alignmentRuntimeConsent'))}"${busy||loading||preparingAlignment()?' disabled':''}>${esc(tr(preparingAlignment()?'alignmentRuntimePreparing':'alignmentRuntimePrepare'))}</button>${errorCode==='voice-comfy-python-required'||runtimeSetup?.errorCode==='voice-comfy-python-required'?`<a class="button" href="#comfy/launcher?returnTo=director%2Fmusic-video">${esc(tr('openLauncher'))}</a>`:''}</div>`:''}</section>`;
    }
    return `<section class="mh-voice-availability" data-hub-voice-availability><div><strong>${esc(tr(current.ready?'voiceReadyTitle':current.modelReady?'voiceRuntimeNeeded':current.status==='unknown'?'voiceInspectTitle':'voiceModelNeeded'))}</strong><p>${esc(tr('voiceScopeHelp'))}</p></div>${current.modelReady?`<dl><dt>${tr('voiceModelFolder')}</dt><dd><code>${esc(current.modelPath)}</code></dd>${sourceName?`<dt>${tr('voiceEnvironment')}</dt><dd>${esc(sourceName)}</dd>`:''}</dl>`:''}${!current.ready?`<p class="mh-warning">${esc(tr(current.modelReady?'voiceRuntimeHelp':current.status==='unknown'?'voiceInspectUnknown':'voiceModelHelp'))}</p>`:`<p class="mh-voice-ready-help">${tr('voiceNoDownload')}</p>`}</section>`;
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
  // One file of the model, as words under the line of light.
  const roleHue=role=>/diffusion|checkpoint|unet|tts|asr/.test(role||'')?'#d7f25c':/text_enc|^clip$/.test(role||'')?'#7fb2ff':/vae/.test(role||'')?'#6fe0b4':/lora/.test(role||'')?'#c79bff':'#ffa797';
  const fileTone=variant=>variant?.status==='verified'?'ok':variant?.status==='missing'?'no':'un';
  function sharedCount(variant){
    if(!variant?.sha256)return 0;let count=0;
    for(const bundle of bundles)if(bundle.id!==selectedId&&(bundle.components||[]).some(component=>(component.variants||[]).some(item=>item.sha256===variant.sha256)))count++;
    return count;
  }
  function componentView(component){
  const {variant,included}=choice(component);if(!variant)return '';
  const name=catalogText(component,'label')||component.role,id='mh-component-'+encodeURIComponent(key(component));
  const voiceFile=variant.runtimePresence?.present===true?variant.runtimePresence:null;
  const outside=variant.status==='outside-paths',url=safeUrl(variant.sourceUrl),shared=sharedCount(variant);
  const selectedAutomatically=selection.get(key(component))?.automatic&&variant.status==='verified'&&variant.id!==component.defaultVariantId;
  const label=catalogText(variant,'label')||variant.id,many=component.variants.length>1;
  return `<article class="mh-component mhx-part${included?' is-included':''}" data-part="${esc(component.id)}" data-tone="${fileTone(variant)}" data-file-status="${esc(voiceFile?'voice-used':variantStatus(variant))}" data-component-role="${esc(component.role||'')}" style="--c:${roleHue(component.role)}"><header><input type="checkbox" class="mhx-include" data-hub-include="${esc(component.id)}" aria-labelledby="${esc(id)}-name ${esc(id)}-required" title="${esc(uiText('Include this file','이 파일 포함'))}" ${included?'checked':''} ${busy?'disabled':''}><strong id="${esc(id)}-name">${esc(name)}</strong><small id="${esc(id)}-required" class="mh-requirement">${esc(tr(component.required===false?'optional':'required'))}</small>${voiceFile?badge('voice-used','voiceUsedFile'):''}</header>
    <code class="mhx-file" title="${esc(variant.filename)}">${esc(variant.filename)}</code>
    <p class="mhx-meta"><span title="${esc(label)}">${esc(label.split(' · ')[0])}</span> · <em>${esc(bytes(variant.sizeBytes))}</em> ${badge(variantStatus(variant))}</p>
    ${shared?`<p class="mhx-shared">${esc(uiText(shared+(shared===1?' other model uses this file too':' other models use this file too'),'다른 모델 '+shared+'개도 이 파일을 써요'))}</p>`:''}
    ${selectedAutomatically?`<p class="mh-selection-note">${tr('existingVariantSelected')}</p>`:''}
    ${voiceFile?`<p class="mh-path mh-voice-file"><span>${tr('voiceUsedFile')}</span><code>${esc(voiceFile.path)}</code></p><div class="mh-pinned-status"><span>${tr('voicePinnedFile')}</span>${badge(variantStatus(variant))}</div>`:''}
    ${outside?`<div class="mh-outside-notice"><span>${tr(variant.connectionAvailable===true?'outsideConnectHelp':'outsideHelp')}</span>${variant.connectionAvailable===true?`<button type="button" class="mhx-chip" data-model-hub="connect-component" data-value="${esc(component.id)}" ${busy||loading?'disabled':''}>${esc(uiText('Connect folder','폴더 연결'))}</button>`:`<a class="mhx-chip" href="#comfy/launcher">${tr('openLauncher')}</a>`}</div>`:''}
    <div class="mhx-more">${many?`<details class="mhx-fold mhx-kinds" data-hub-fold="variants:${esc(component.id)}" ${openFolds.has('variants:'+key(component))?'open':''}><summary>${esc(uiText(component.variants.length+' file kinds','파일 종류 '+component.variants.length+'가지'))}</summary><div class="mh-variant-options" role="radiogroup" aria-label="${esc(name+' · '+tr('variant'))}">${component.variants.map(item=>{
      const checked=item.id===variant.id,itemLabel=catalogText(item,'label')||item.id;
      const existingPath=item.status==='outside-paths'?(item.matches||[]).find(match=>match.match==='sha256'&&match.configured===false)?.path:'';
      return `<label class="mh-variant-row${checked?' is-selected':''}"><input type="radio" name="${esc(id)}-variant" data-hub-variant="${esc(component.id)}" value="${esc(item.id)}" ${checked?'checked':''} ${busy?'disabled':''}><span class="mh-variant-name"><strong title="${esc(item.filename)}">${esc(item.filename)}</strong><small title="${esc(existingPath||itemLabel)}">${esc(itemLabel)}${item.id===component.defaultVariantId?' · '+esc(uiText('Default preset','기본 프리셋')):''}${existingPath?' · '+esc(existingPath):''}</small></span><span class="mh-variant-size">${esc(bytes(item.sizeBytes))}</span><span class="mh-variant-status">${badge(variantStatus(item))}</span></label>`;
    }).join('')}</div></details>`:''}<details class="mhx-fold mh-file-evidence" data-hub-fold="file:${esc(component.id)}" ${openFolds.has('file:'+key(component))?'open':''}><summary title="${esc(uiText('File details & sources','파일 정보 · 출처'))}"><span class="mh-evidence-label">${esc(uiText('File details & sources','파일 정보 · 출처'))}</span></summary><div class="mh-file-evidence-body"><p class="mhx-role"><code class="mh-role">${esc(component.role||'')}</code></p>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>`:''}${variant.repo?`<p>${esc(variant.repo)}</p>`:''}${variant.matches?.length?matchesView(variant):(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr(variant.status==='verified'?'verifiedHelp':variant.status==='conflict'?'matchMismatch':'presentHelp')}</span>${variant.installedPaths.map(path=>`<code>${esc(typeof path==='string'?path:path.path)}</code>`).join('')}</p>`:`<p class="mh-path">${tr('localFile')}: ${esc(tr(variantStatus(variant)))}</p>`}${!voiceFile&&variant.status==='present'?`<p>${tr('presentHelp')}</p>`:''}${variant.status==='conflict'?`<p class="mh-warning">${tr('conflictHelp')}</p>`:''}${variant.candidateCount>0?`<p>${esc(tr('candidateHelp',{count:variant.candidateCount}))}</p>`:''}${['gated','unavailable'].includes(variant.remoteStatus)?`<p class="mh-warning">${esc(tr(variant.remoteStatus))}${variant.remoteReason?' · '+esc(variant.remoteReason):''}</p><p>${tr('sourceStatusHelp')}</p>`:''}${variant.presetCompatible===false?`<p class="mh-variant-note mh-warning">${tr('manualVariant')}</p>`:''}${variant.note?`<p class="mh-source-note">${esc(catalogText(variant,'note'))}</p>`:''}</div></details></div></article>`;
}
  // The line itself: one stretch per file, as long as the file is heavy. A running download fills its stretches.
  function activeJob(){return jobs.find(job=>job.environmentId===environmentId&&job.bundleId===selectedId&&activeStatuses.has(job.status));}
  function beamView(bundle){
    const job=activeJob();let left=Number(job?.bytes)||0;const got=new Map();
    for(const file of job?.files||[]){const size=Number(file.sizeBytes)||0,done=file.status==='existing'?size:Math.min(size,left);if(file.status!=='existing')left-=done;got.set(file.componentId,size?done/size:0);}
    return `<div class="mhx-beam" data-hub-beam role="img" aria-label="${esc(uiText('Files of this model by size','이 모델의 파일을 용량 순서대로'))}">${(bundle.components||[]).map(component=>{
      const {variant,included}=choice(component);if(!variant)return '';
      const tone=fileTone(variant),flowing=job&&got.has(component.id)&&tone!=='ok',part=flowing?Math.round(got.get(component.id)*1000)/10:tone==='no'?0:100;
      return `<span class="mhx-seg" data-seg="${esc(component.id)}" data-tone="${tone}" ${included?'':'data-out'} ${flowing?'data-flow':''} style="--c:${roleHue(component.role)};flex-grow:${Math.max((Number(variant.sizeBytes)||0)/1024**3,.35).toFixed(3)}"><i style="width:${part}%"></i></span>`;
    }).join('')}</div>`;
  }
  function bundleTone(bundle){
    if(bundle.runtimeAvailability)return bundle.runtimeAvailability.ready?'ready':bundle.runtimeAvailability.modelReady?'check':'need';
    const summary=modelHubBundleFileSummary(bundle);
    return summary.status==='verified'?'ready':summary.status==='missing'||summary.status==='partial'&&summary.counts.missing?'need':'check';
  }
  function footView(bundle){
  const included=(bundle.components||[]).map(component=>({component,...choice(component)})).filter(row=>row.included&&row.variant);
  const pending=included.filter(row=>!['verified','outside-paths'].includes(row.variant.status));
  const connecting=included.filter(row=>row.variant.status==='outside-paths');
  const known=pending.every(row=>Number.isSafeInteger(row.variant.sizeBytes)&&row.variant.sizeBytes>=0),size=pending.reduce((sum,row)=>sum+(Number.isSafeInteger(row.variant.sizeBytes)?row.variant.sizeBytes:0),0);
  const destinations=included.filter(row=>!['present','verified'].includes(row.variant.status)&&(row.variant.status!=='outside-paths'||row.variant.connectionAvailable===true));
  const outside=included.some(row=>row.variant.status==='outside-paths'&&row.variant.connectionAvailable!==true),canReview=!invalidSubset()&&included.length>0&&!outside&&included.every(row=>!!(row.destinationPath||row.destination));
  const installedVoice=bundle.runtimeAvailability?.modelReady===true,job=activeJob();
  const reviewLabel=pending.length?uiText('Get','받기')+(known?' · '+bytes(size):''):connecting.length?uiText('Review folder connections','폴더 연결 검토'):uiText('Review files','파일 검토');
  const stage=!included.length?uiText('No files selected','선택한 파일 없음'):pending.length?uiText(pending.length+' to download','받을 파일 '+pending.length+'개'):connecting.length?uiText('Connect '+connecting.length+' folders','폴더 연결 '+connecting.length+'개'):uiText('Files verified','파일 확인됨');
  return `<div class="mhx-act mh-detail-actions" ${installedVoice&&!pinnedOpen.has(bundle.id)?'hidden':''}><button type="button" class="mhx-go${job?' is-busy':pending.length||connecting.length?'':' is-quiet'}" data-model-hub="review" title="${esc(uiText('Files, source versions and folders are shown before anything starts.','시작 전에 받을 파일 · 배포 버전 · 저장 위치를 보여 줘요.'))}" ${busy||loading||!canReview||job?'disabled':''}>${esc(job?uiText('Getting','받는 중')+' · '+bytes(job.bytes||0)+' / '+bytes(job.totalBytes||0):reviewLabel)}</button><div class="mhx-steps mh-readiness-flow" title="${esc(uiText('Downloads, library registration and generation readiness are checked separately.','다운로드 · 라이브러리 등록 · 생성 준비는 각각 확인해요.'))}"><span data-stage="files" data-pending="${pending.length>0||connecting.length>0}" title="${included.filter(row=>row.variant.status==='verified').length}/${included.length} ${esc(uiText('verified','검증됨'))}">${esc(stage)}</span><span>${esc(uiText('Library sync','라이브러리 동기화'))}</span><span data-on="${bundle.runtimeAvailability?.ready===true}" title="${esc(bundle.runtimeAvailability?.ready===true?uiText('Ready','준비됨'):uiText('Separate check needed','별도 확인 필요'))}">${esc(uiText('Generation','생성 준비'))}</span></div>${outside?`<p class="mh-warning">${tr('outsideReviewHelp')}</p>`:''}</div>
    <div class="mhx-say mh-review-sidebar" data-bundle-id="${esc(bundle.id)}"><section class="mh-size-summary" hidden><div class="mh-review-size"><strong>${esc(tr('downloadSize'))}</strong><span>${esc(known?bytes(size):uiText('Check at review','검토 시 확인'))}</span><small>${pending.length} ${esc(uiText('files','개 파일'))}${connecting.length?' · '+connecting.length+' '+esc(uiText('folder connections','개 폴더 연결')):''}</small></div></section>
    ${destinations.length?`<section class="mh-destinations">${destinations.length>3?`<details class="mhx-fold mhx-places" data-hub-fold="places:all" ${openFolds.has('places:'+bundle.id+':all')?'open':''}><summary>${esc(uiText(destinations.length+' save places','저장 위치 '+destinations.length+'곳'))} · <code>${esc([...new Set(destinations.map(row=>row.destinationPath||row.destination?.path||''))].filter(Boolean).slice(0,1).join(''))}</code>${new Set(destinations.map(row=>row.destinationPath||row.destination?.path||'')).size>1?' …':''}</summary>`:''}${destinations.map(({component,variant,destination,destinationPath})=>`<div class="mh-destination"><span class="mh-destination-role" title="${esc(component.role||'')}">${esc(catalogText(component,'label')||component.role||component.id)}</span><span class="mhx-arrow">→</span>${destinationPath?`<code class="mh-destination-path" data-hub-destination-path="${esc(component.id)}" title="${esc(destinationPath)}">${esc(destinationPath)}</code>`:variant.destinations?.length?`<select data-hub-destination="${esc(component.id)}" title="${esc(destination?.path||'')}" aria-label="${esc((catalogText(component,'label')||component.role)+' · '+tr('destination'))}" ${busy?'disabled':''}>${variant.destinations.map(item=>`<option value="${esc(item.id)}" ${item.id===destination?.id?'selected':''}>${esc(item.path)}</option>`).join('')}</select>`:`<small class="mh-warning">${tr('noDestination')}</small>`}<span class="mh-destination-actions">${destinationPath?`<button type="button" class="mhx-text" data-model-hub="reset-destination" data-value="${esc(component.id)}" ${busy?'disabled':''}>${esc(uiText('Default folder','기본 폴더'))}</button>`:''}<button type="button" class="mhx-text" data-model-hub="browse-destination" data-value="${esc(component.id)}" title="${esc(tr('oneTimeDestinationHelp'))}" ${busy?'disabled':''}>${esc(uiText('Another folder…','다른 폴더…'))}</button></span>${destination?.configured===false&&!destinationPath?`<small class="mh-warning mh-connection-help" title="${esc(tr('loaderConnectionHelp'))}">${esc(uiText('Folder connection required','폴더 연결 필요'))}</small>`:''}</div>`).join('')}${destinations.length>3?'</details>':''}<span class="mhx-keep"><small class="mh-destination-help" title="${esc(tr('oneTimeDestinationHelp'))}">${esc(uiText('Matching files are kept. Interrupted downloads can resume.','동일한 파일은 유지하며, 중단된 다운로드는 이어받을 수 있어요.'))}</small> <button type="button" class="mhx-text" data-model-hub="destination-details">${esc(uiText('How folders are chosen','폴더를 고르는 기준'))}</button></span></section>`:''}
    <section class="mh-discovery"><span>${tr('alreadyHaveFiles')}</span> <button type="button" class="mhx-text" data-model-hub="check-existing" ${busy||loading||!included.length?'disabled':''}>${esc(tr('checkExisting'))}</button><button type="button" class="mhx-text" data-model-hub="browse-existing" ${busy||loading||!included.length?'disabled':''}>${esc(tr('browseExisting'))}</button>${locationsView()}${discoveryNote?`<p class="mh-discovery-note" role="status">${esc(discoveryNote)}</p>`:''}</section>
    <div data-hub-jobs>${jobView()}</div></div>`;
}
  const roleOrder=['generation','videoGeneration','motionTransfer','upscale','musicGeneration','soundGeneration','speechGeneration','speechRecognition','dependency'];
  function visibleBundles(){
    const text=query.trim().toLowerCase();
    const list=bundles.filter(bundle=>(!family||bundle.family===family)&&(!onlyNeeded||bundleTone(bundle)==='need')&&(!text||[bundle.name,bundle.family,catalogText(bundle,'summary'),...(bundle.components||[]).flatMap(item=>[catalogText(item,'label'),...(item.variants||[]).flatMap(v=>[catalogText(v,'label'),v.filename])])].join(' ').toLowerCase().includes(text)));
    const roles=[...new Set([...roleOrder,...list.map(bundle=>bundle.role||'dependency')])];
    return roles.flatMap(role=>list.filter(bundle=>(bundle.role||'dependency')===role));
  }
  const familyHue=name=>{let hue=0;for(const letter of String(name||''))hue=(hue*31+letter.charCodeAt(0))%360;return hue;};
  function heroSub(bundle){
    const tone=bundleTone(bundle),rest=String(bundle.name).split(' · ').slice(1).join(' · ');
    const rows=(bundle.components||[]).map(choice).filter(row=>row.included&&row.variant),total=rows.reduce((sum,row)=>sum+(Number(row.variant.sizeBytes)||0),0),pending=rows.filter(row=>row.variant.status==='missing'),need=pending.reduce((sum,row)=>sum+(Number(row.variant.sizeBytes)||0),0),job=activeJob();
    const required=(bundle.components||[]).filter(component=>component.required!==false),readyCount=required.filter(component=>choice(component).variant?.status==='verified').length;
    const lead=job?`<b data-tone="need">${esc(bytes(Math.max(0,(job.totalBytes||0)-(job.bytes||0))))}</b> ${esc(uiText('to go','남았어요'))}`:tone==='need'&&pending.length?`<b data-tone="need">${esc(bytes(need))}</b> ${esc(uiText('more and it is ready','더 받으면 쓸 수 있어요'))}`:'';
    return `${rest?`<span>${esc(rest)}</span>`:''}${lead?`<span>${lead}</span>`:''}${job?'':`<span class="mhx-badge" data-tone="${tone}">${bundleBadge(bundle)}</span>`}<span>${esc(bytes(total))} · ${esc(uiText(rows.length+(rows.length===1?' file':' files'),'파일 '+rows.length+'개'))}</span><span class="mh-bundle-progress" role="img" aria-label="${esc(uiText('Required files verified','필수 파일 검증'))} ${readyCount}/${required.length}" title="${esc(uiText('Required files verified','필수 파일 검증'))}"><span>${readyCount}/${required.length}</span></span>`;
  }
  function heroBody(bundle){
    const installedVoice=bundle.runtimeAvailability?.modelReady===true;
    const parts=bundle.components||[],small=parts.length>6?parts.filter(component=>(Number(choice(component).variant?.sizeBytes)||0)<100*1024**2):[],smallOpen=openFolds.has('small:'+bundle.id+':files');
    const files=`${beamView(bundle)}<div class="mh-components mhx-parts">${parts.filter(component=>!small.includes(component)).map(componentView).join('')}${small.length?`<details class="mhx-fold mhx-small" data-hub-fold="small:files" ${smallOpen?'open':''}><summary>${esc(uiText(small.length+' small files','작은 파일 '+small.length+'개'))} · ${esc(bytes(small.reduce((sum,component)=>sum+(Number(choice(component).variant?.sizeBytes)||0),0)))}</summary><div class="mhx-parts">${small.map(componentView).join('')}</div></details>`:''}</div>`;
    return `${voiceAvailabilityView(bundle)}${installedVoice?`<details class="mh-pinned-files mhx-fold" data-hub-pinned="${esc(bundle.id)}" ${pinnedOpen.has(bundle.id)?'open':''}><summary>${tr('voicePinnedDetails')}</summary><p>${tr('voicePinnedHelp')}</p>${files}</details>`:files}<div class="mhx-foot">${footView(bundle)}</div>`;
  }
  function heroAbout(bundle){
    const open=openFolds.has('about:'+bundle.id);
    return `<div class="mhx-clip" data-hub-clip ${open?'data-open':''}><p class="mh-summary">${esc(catalogText(bundle,'summary'))}</p><p class="mhx-links mh-source-links">${sources(bundle)}${(bundle.dependencies||[]).map(item=>{const text=typeof item==='string'?item:catalogText(item,'label')||item.name||item.message||'';return text?`<span class="mh-dependencies">${esc(text)}${safeUrl(item?.url)?` <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>`:''}</span>`:'';}).join('')}</p></div><button type="button" class="mhx-text mhx-readmore" data-model-hub="about" aria-expanded="${open}" ${open?'':'hidden'}>${esc(open?uiText('Show less','접기'):uiText('Read more','더 보기'))}</button>`;
  }
  function step(delta){
    const list=visibleBundles(),index=list.findIndex(bundle=>bundle.id===selectedId),next=list[index<0?0:index+delta];
    if(!next||busy||dialog||infoDialog)return;direction=delta;selectedId=next.id;discoveryNote='';paint();
  }
  function paint(){
    if(!host?.isConnected)return;
    const document=host.ownerDocument;let root=host.querySelector(':scope > .mhx');
    if(!root){
      host.innerHTML=`<section class="mh-hub mhx"><div class="mhx-aura" aria-hidden="true"><i></i><i></i><i></i></div><div class="mhx-top"><span class="mhx-name">${esc(uiText('Model hub','모델 허브'))}</span><span class="mhx-env" data-hub-env-slot></span><span class="mhx-gap"></span><label class="mh-search mhx-find"><input type="search" data-hub-search aria-label="${tr('search')}" placeholder="${tr('search')}"></label><a class="mhx-text" href="#activity/all?domain=comfy&amp;scope=comfy-model-downloads">${esc(tr('activity'))}</a><a class="mhx-text" href="#settings/downloads">${esc(tr('downloadSettings'))}</a></div><div class="mhx-row"><nav class="mhx-roles" data-hub-roles aria-label="${esc(tr('bundles'))}"></nav><p class="mhx-tally mh-availability-help" data-hub-tally title="${esc(tr('availabilityHelp'))}"></p></div><div class="mhx-status" data-hub-status></div><button type="button" class="mhx-ghost is-prev" data-model-hub="step" data-value="-1" tabindex="-1" aria-hidden="true"></button><button type="button" class="mhx-ghost is-next" data-model-hub="step" data-value="1" tabindex="-1" aria-hidden="true"></button><section class="mh-detail mhx-stage" data-hub-stage aria-label="${tr('bundleDetails')}"></section><nav class="mh-bundles mhx-rail" data-hub-rail aria-label="${tr('bundles')}"></nav></section>`;
      root=host.querySelector(':scope > .mhx');
    }
    const focus=document.activeElement,control=focus&&host.contains(focus)?['hubVariant','hubDestination','hubInclude'].find(name=>focus.dataset[name]!==undefined):null;
    const search=root.querySelector('[data-hub-search]');if(search!==focus&&search.value!==query)search.value=query;
    const list=visibleBundles(),bundle=selected(),at=list.findIndex(item=>item.id===selectedId);
    root.dataset.loading=String(loading);root.dataset.busy=String(busy);
    // environment, as words: the list opens where the name stands
    const names=environments.length>1&&selectEnvironment;
    root.querySelector('[data-hub-env-slot]').innerHTML=`<button type="button" class="mhx-text" data-model-hub="environments" aria-expanded="${envOpen}" ${names?'':'disabled'}>${esc(environmentName||'ComfyUI')}${names?' ▾':''}</button>${names&&envOpen?`<span class="mhx-envs">${environments.map(item=>`<button type="button" data-hub-env="${esc(item.id)}" aria-pressed="${item.id===environmentId}">${esc(item.name)}</button>`).join('')}</span>`:''}`;
    root.querySelector('[data-hub-status]').innerHTML=statusView()+(loading&&bundles.length?`<span class="mh-loading" role="status">${tr('loading')}</span>`:'');
    const roles=[...new Set(list.map(item=>item.role||'dependency'))];
    root.querySelector('[data-hub-roles]').innerHTML=roles.map(role=>`<button type="button" data-model-hub="role" data-value="${esc(role)}" aria-pressed="${(bundle?.role||'dependency')===role}">${esc(tr(role))}</button>`).join('');
    const ready=bundles.filter(item=>bundleTone(item)==='ready').length,needed=bundles.filter(item=>bundleTone(item)==='need');
    root.querySelector('[data-hub-tally]').innerHTML=bundles.length?`${esc(uiText(ready+' of '+bundles.length+' ready',bundles.length+'개 가운데 '+ready+'개 준비됨'))}${needed.length||onlyNeeded?` · <button type="button" class="mhx-text" data-model-hub="only-needed" aria-pressed="${onlyNeeded}">${esc(onlyNeeded?uiText('Show all','전체 보기'):uiText(needed.length+' to get','받을 것 '+needed.length+'개만 보기'))}</button>`:''} · <button type="button" class="mhx-text mh-refresh" data-model-hub="refresh" ${busy||loading?'disabled':''}>${esc(tr('refresh'))}</button>`:'';
    let last='';root.querySelector('[data-hub-rail]').innerHTML=list.map(item=>{const gap=last&&last!==(item.role||'dependency');last=item.role||'dependency';return `${gap?'<span class="mhx-railgap"></span>':''}<button type="button" class="mhx-tick" data-model-hub="select" data-value="${esc(item.id)}" data-tone="${bundleTone(item)}" data-bundle-role="${esc(item.role||'')}" aria-pressed="${item.id===selectedId}" ${busy?'disabled':''}><i></i><strong title="${esc(item.name)}">${esc(item.name)} <em>${bundleListBadge(item)}</em></strong></button>`;}).join('');
    const ghost=(delta,node)=>{const item=at<0?null:list[at+delta];node.textContent=item?String(item.name).split(' · ')[0]:'';node.hidden=!item;};
    ghost(-1,root.querySelector('.mhx-ghost.is-prev'));ghost(1,root.querySelector('.mhx-ghost.is-next'));
    const stage=root.querySelector('[data-hub-stage]');let hero=stage.querySelector('.mhx-hero:not(.is-leaving)');
    if(!bundle){for(const old of stage.querySelectorAll('.mhx-hero'))old.remove();stage.innerHTML=`<p class="mh-empty mhx-empty">${tr(loading?'loading':bundles.length&&!list.length?'noResults':'chooseBundle')}</p>`;return;}
    stage.querySelector('.mhx-empty')?.remove();
    if(hero?.dataset.bundleId!==bundle.id){
      const came=hero?direction||1:0;
      for(const old of stage.querySelectorAll('.mhx-hero:not(.is-leaving)')){old.classList.add('is-leaving',came>=0?'to-left':'to-right');setTimeout(()=>old.remove(),700);}
      hero=document.createElement('article');hero.className='mhx-hero is-fresh'+(came>0?' from-right':came<0?' from-left':'');hero.dataset.bundleId=bundle.id;
      const main=String(bundle.name).split(' · ')[0];
      hero.innerHTML=`<header class="mh-detail-heading"><p class="mhx-family">${esc(bundle.family||'')}</p><h2 title="${esc(bundle.name)}">${main.split(' ').map((word,index)=>`<span style="animation-delay:${index*70}ms">${esc(word)}</span>`).join(' ')}</h2><p class="mhx-sub" data-hero-sub></p></header><div class="mhx-about" data-hero-about></div><div class="mh-detail-body" data-bundle-id="${esc(bundle.id)}" data-hero-body></div>`;
      stage.prepend(hero);stage.scrollTop=0;const fresh=hero;
      (document.defaultView?.requestAnimationFrame||(run=>setTimeout(run,16)))(()=>fresh.classList.remove('from-right','from-left'));setTimeout(()=>fresh.classList.remove('is-fresh'),1300);
      root.style.setProperty('--mhx-hue',familyHue(bundle.family));direction=0;
    }
    hero.querySelector('[data-hero-sub]').innerHTML=heroSub(bundle);
    hero.querySelector('[data-hero-about]').innerHTML=heroAbout(bundle);
    {const clip=hero.querySelector('[data-hub-clip]'),more=hero.querySelector('[data-model-hub=about]');if(clip&&more&&!clip.hasAttribute('data-open'))more.hidden=![...clip.children].some(node=>node.scrollHeight>node.clientHeight+2);}
    hero.querySelector('[data-hero-body]').innerHTML=heroBody(bundle);
    hero.querySelector('[data-hub-pinned]')?.addEventListener('toggle',event=>{const details=event.currentTarget,id=details.dataset.hubPinned;if(!details.isConnected)return;details.open?pinnedOpen.add(id):pinnedOpen.delete(id);const actions=hero.querySelector('.mh-detail-actions');if(actions)actions.hidden=!details.open;});
    for(const fold of hero.querySelectorAll('[data-hub-fold]'))fold.addEventListener('toggle',()=>{const [kind,id]=fold.dataset.hubFold.split(':'),name=kind+':'+selectedId+':'+id;fold.open?openFolds.add(name):openFolds.delete(name);});
    choicePickers?.sync();
    if(control){const next=[...host.querySelectorAll('[data-hub-variant], [data-hub-destination], [data-hub-include]')].find(node=>node.dataset[control]===focus.dataset[control]&&(control!=='hubVariant'||node.value===focus.value));next?.focus({preventScroll:true});}
  }
  function closeReview(){dialog?.close?.();dialog?.remove();dialog=null;review=null;host?.querySelector('[data-model-hub="review"]')?.focus();}
  function showReview(){
    if(!review||!host?.isConnected)return;dialog=document.createElement('dialog');dialog.className='mh-review';dialog.setAttribute('aria-labelledby','mh-review-title');
    const allExisting=review.files.every(file=>file.status==='existing'),needsConnection=review.files.some(file=>file.configured===false);
    const fileRow=file=>`<article data-review-file="${esc(file.status==='existing'?'existing':'download')}"><div class="mhx-rv-line"><strong>${esc(file.filename)}</strong>${badge(file.status==='existing'?'verified':'download')}<span class="mhx-rv-size">${esc(bytes(file.sizeBytes))}</span></div><p class="mhx-rv-to"><span>→</span><code title="${esc(file.destination)}">${esc(file.destination)}</code></p><details><summary>${tr('verification')}</summary><p>${safeUrl(file.sourceUrl)?`<a href="${esc(safeUrl(file.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(file.repo||tr('officialFile'))} ↗</a>`:esc(file.repo||'')} · ${esc(bytes(file.sizeBytes))}</p>${routingView(file)}<p>SHA256 <code>${esc(file.sha256)}</code></p><p>${tr('revision')} <code>${esc(file.revision)}</code></p></details></article>`;
    const toGet=review.files.filter(file=>file.status!=='existing'),have=review.files.filter(file=>file.status==='existing');
    dialog.innerHTML=`<header><div><h2 id="mh-review-title">${tr('reviewTitle')}</h2><p>${esc(selected()?.name||'')}</p></div><button type="button" class="mhx-rv-close" data-model-hub="close-review" aria-label="${esc(tr('close'))}" title="${esc(tr('close'))}">✕</button></header><div class="mh-review-body"><div class="mh-review-total"><span>${esc(bytes(review.downloadSize))}</span><strong>${tr('downloadSize')}</strong></div><div class="mhx-rv-beam" aria-hidden="true">${review.files.map(file=>`<i data-have="${file.status==='existing'}" style="flex-grow:${Math.max((Number(file.sizeBytes)||0)/1024**3,.35).toFixed(3)}"></i>`).join('')}</div><p class="mhx-rv-note">${tr('reviewExplained')}</p>${allExisting?`<p class="mh-verified-notice" role="status">${tr(needsConnection?'allPresentConnect':'allPresent')}</p>`:''}${(review.warnings||[]).map(warning=>`<p class="mh-warning">${esc(warning)}</p>`).join('')}${toGet.length?`<h3>${esc(uiText('To download','받을 파일'))} <small>${toGet.length}</small></h3>${toGet.map(fileRow).join('')}`:''}${have.length?`<h3>${esc(uiText('Already here','이미 있는 파일'))} <small>${have.length}</small></h3>${have.map(fileRow).join('')}`:''}<p class="mhx-rv-note">${tr('assetRegistrationHelp')}</p></div><footer>${button('close-review','cancel')}${button('start',allExisting&&needsConnection?'connectExisting':'startDownloads',!review.files.some(file=>file.status==='download')&&!needsConnection,true)}</footer>`;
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
      const data=await api(route('/jobs'));if(own!==epoch)return;const before=jobs.filter(job=>activeStatuses.has(job.status)).map(job=>job.id);jobs=Array.isArray(data.jobs)?data.jobs:jobs;if(jobs.some(job=>activeStatuses.has(job.status))||before.length)paint();if(before.some(id=>jobs.some(job=>job.id===id&&!activeStatuses.has(job.status))))void refresh();}
    catch{/* Preserve the last known task until its next successful poll. */}finally{if(own===epoch)polling=false;}
  }
  function unmount(){epoch++;events?.abort();events=null;choicePickers?.destroy?.();choicePickers=null;picker.cancel();clearInterval(poll);poll=null;closeReview();closeInfo();host=null;loading=false;busy=false;polling=false;progressMessage='';runtimeSetup=null;envOpen=false;}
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
  function mount(element,{environmentId:id,environment,target:requestedTarget,environments:knownEnvironments,onSelectEnvironment}={}){
    unmount();host=element;target=requestedTarget||readModelHubTarget(globalThis.location?.hash||globalThis.window?.location?.hash||'');const next=id||environment?.id||'';if(environmentId!==next){bundles=[];selection.clear();pinnedOpen.clear();openFolds.clear();jobs=[];inventory=null;}if(target.bundleId){selectedId=target.bundleId;query='';family='';onlyNeeded=false;if(Array.isArray(target.componentIds))for(const key of selection.keys())if(key.startsWith(target.bundleId+':'))selection.delete(key);}environmentId=next;environmentName=environment?.name||'';environments=Array.isArray(knownEnvironments)?knownEnvironments:[];selectEnvironment=typeof onSelectEnvironment==='function'?onSelectEnvironment:null;events=new AbortController();error='';errorUrl='';errorCode='';discoveryNote='';direction=0;
    host.addEventListener('click',event=>{const existing=event.target.closest('[data-hub-existing-variant]');if(existing){useExistingVariant(existing);return;}const environmentChoice=event.target.closest('[data-hub-env]');if(environmentChoice){envOpen=false;if(environmentChoice.dataset.hubEnv!==environmentId)selectEnvironment?.(environmentChoice.dataset.hubEnv);else paint();return;}const target=event.target.closest('[data-model-hub]');if(envOpen&&target?.dataset.modelHub!=='environments'){envOpen=false;if(!target)paint();}if(!target||target.disabled||target.closest('dialog'))return;const action=target.dataset.modelHub,value=target.dataset.value;if(action==='select'){const list=visibleBundles();direction=Math.sign(list.findIndex(item=>item.id===value)-list.findIndex(item=>item.id===selectedId))||1;selectedId=value;discoveryNote='';paint();}if(action==='step')step(Number(value));if(action==='role'){const first=visibleBundles().find(item=>(item.role||'dependency')===value);if(first&&first.id!==selectedId){const list=visibleBundles();direction=Math.sign(list.indexOf(first)-list.findIndex(item=>item.id===selectedId))||1;selectedId=first.id;discoveryNote='';paint();}}if(action==='only-needed'){onlyNeeded=!onlyNeeded;const list=visibleBundles();if(list.length&&!list.some(item=>item.id===selectedId))selectedId=list[0].id;paint();}if(action==='about'){const name='about:'+selectedId;openFolds.has(name)?openFolds.delete(name):openFolds.add(name);paint();}if(action==='environments'){envOpen=!envOpen;paint();}if(action==='locations'||action==='destination-details')openInfo(action);if(action==='refresh')void refresh();if(action==='check-existing')void checkExisting();if(action==='browse-existing')void checkExisting(true);if(action==='browse-destination')void browseDestination(value);if(action==='reset-destination')resetDestination(value);if(action==='review')void prepare();if(action==='connect-component')void prepare(value);if(['cancel-job','retry-job'].includes(action))void run(async own=>{const data=await api(route('/jobs/'+encodeURIComponent(value)+(action==='cancel-job'?'/cancel':'/retry')),{});if(own===epoch&&data.job)jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];});},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-hub-search]')){query=event.target.value;const list=visibleBundles();if(list.length&&!list.some(item=>item.id===selectedId))selectedId=list[0].id;paint();}},{signal:events.signal});
    host.addEventListener('change',event=>{if(busy)return;const input=event.target;const id=input.dataset.hubVariant||input.dataset.hubDestination||input.dataset.hubInclude,component=selected()?.components.find(item=>item.id===id);if(!component)return;const item=choice(component),value={variantId:item.variant?.id,...(item.destinationPath?{destinationPath:item.destinationPath}:{destinationId:item.destination?.id}),included:item.included};if(input.dataset.hubVariant){value.variantId=input.value;value.destinationId='';delete value.destinationPath;}if(input.dataset.hubDestination){value.destinationId=input.value;delete value.destinationPath;}if(input.dataset.hubInclude)value.included=input.checked;selection.set(key(component),value);paint();},{signal:events.signal});
    host.addEventListener('click',event=>{const button=event.target.closest('[data-model-hub="prepare-alignment-runtime"]');if(button&&!button.disabled&&!button.closest('dialog'))void prepareAlignmentRuntime();},{signal:events.signal});
    // Pointing at a file's words lights its stretch of the line, and the other way round.
    const point=event=>{const hero=event.target.closest?.('.mhx-hero');if(!hero)return;const item=event.type==='mouseover'?event.target.closest('[data-part],[data-seg]'):null,id=item?.dataset.part||item?.dataset.seg||'';if((hero.dataset.point||'')===id)return;hero.dataset.point=id;for(const node of hero.querySelectorAll('[data-part],[data-seg]'))node.toggleAttribute('data-hot',!!id&&(node.dataset.part||node.dataset.seg)===id);};
    host.addEventListener('mouseover',point,{signal:events.signal});host.addEventListener('mouseout',event=>{if(!event.relatedTarget?.closest?.('[data-part],[data-seg]'))point(event);},{signal:events.signal});
    // The wheel turns to the next model when there is nothing to scroll; the arrow keys always do.
    host.addEventListener('wheel',event=>{const stage=event.target.closest?.('[data-hub-stage]');if(event.target.closest?.('dialog,.choice-picker-menu'))return;const sideways=Math.abs(event.deltaX)>Math.abs(event.deltaY),amount=sideways?event.deltaX:event.deltaY;if(Math.abs(amount)<8)return;if(!sideways&&stage&&stage.scrollHeight>stage.clientHeight+2&&(amount>0?stage.scrollTop+stage.clientHeight<stage.scrollHeight-2:stage.scrollTop>2)){wheelAt=Date.now();return;}const now=Date.now();if(now-wheelAt<420)return;wheelAt=now;step(amount>0?1:-1);},{signal:events.signal,passive:true});
    host.ownerDocument?.addEventListener?.('keydown',event=>{if(!host?.isConnected||dialog||infoDialog||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;if(event.target?.closest?.('input,select,textarea,[contenteditable],dialog,.choice-picker-menu'))return;if(event.key==='ArrowRight')step(1);if(event.key==='ArrowLeft')step(-1);if(event.key==='Escape'&&envOpen){envOpen=false;paint();}},{signal:events.signal});
    paint();const root=host.querySelector(':scope > .mhx');if(root)choicePickers=enhanceChoicePickers(root,{selector:'select[data-hub-destination]',signal:events.signal});void refresh();poll=setInterval(()=>void pollJobs(),2000);poll?.unref?.();
  }
  return{mount,unmount,refresh,selectBundle(id){selectedId=id;query='';family='';onlyNeeded=false;if(host?.isConnected)paint();}};
}
