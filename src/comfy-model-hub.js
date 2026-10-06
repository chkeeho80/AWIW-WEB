import {t} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import {createComfyRegionPanel} from './comfy-region-panel.js';
import {modelHubVariantStatus,modelHubDefaultVariant,modelHubBundleStatus} from './comfy-model-hub-status.js';
import './locales/comfy-model-hub.js';

const tr=(key,values)=>t('comfyModelHub.'+key,values);
const activeStatuses=new Set(['queued','running','canceling']);
const bytes=value=>Number.isFinite(value)&&value>=0?value>=1024**3?(value/1024**3).toFixed(1)+' GiB':value>=1024**2?(value/1024**2).toFixed(1)+' MiB':Math.round(value/1024)+' KiB':tr('sizeUnchecked');
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};

export function createComfyModelHub({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},chooseFolder,folderPicker}={}){
  let host=null,events=null,epoch=0,environmentId='',bundles=[],selectedId='',query='',family='',selection=new Map(),jobs=[],loading=false,busy=false,error='',errorUrl='',errorCode='',progressMessage='',dialog=null,review=null,poll=null,polling=false,inventory=null,discoveryNote='',locationsOpen=false;
  const picker=folderPicker||createFolderPicker({esc});
  const catalogPanel=createComfyRegionPanel({key:'model-hub',label:()=>tr('bundles'),defaultWidth:280,min:220,max:440,maxRatio:.38});
  const pickFolder=chooseFolder||(options=>picker.choose(options));
  const route=path=>'/model-hub'+path;
  const selected=()=>bundles.find(bundle=>bundle.id===selectedId);
  const key=(component)=>selectedId+':'+component.id;
  function choice(component){
    const stored=selection.get(key(component)),previous=component.variants?.find(item=>item.id===stored?.variantId);
    const keepPrevious=!stored?.automatic||previous?.status==='verified';
    const next=modelHubDefaultVariant(component,keepPrevious?stored?.variantId:undefined);
    const variant=stored?.automatic&&previous&&next?.status!=='verified'?previous:next;
    if(variant?.status==='verified'&&(!stored?.variantId||stored.automatic))selection.set(key(component),{...stored,variantId:variant.id,automatic:true});
    const destination=variant?.destinations?.find(item=>item.id===stored?.destinationId)||variant?.destinations?.find(item=>item.id===variant.destinationId)||variant?.destinations?.[0];
    return{variant,destination,included:stored?.included??component.required!==false};
  }
  const button=(action,label,disabled=false,primary=false,value='')=>`<button type="button" class="button${primary?' primary':''}" data-model-hub="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  const badge=(status,label=status)=>`<span class="mh-badge" data-status="${esc(status||'unknown')}">${esc(tr(label||'unknown'))}</span>`;
  const bundleBadge=bundle=>{const status=modelHubBundleStatus(bundle);return badge(status,'bundle-'+status);};
  const variantStatus=modelHubVariantStatus;
  function sources(bundle){return(bundle.sources||[]).map(source=>{const url=safeUrl(source.url);return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source.label||source.author||tr('officialSource'))} ↗</a>`:'';}).join('');}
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
  function componentView(component){
    const {variant,destination,included}=choice(component);if(!variant)return '';
    const url=safeUrl(variant.sourceUrl),present=['present','verified'].includes(variant.status),name=component.label||component.role;
    const alternatives=(component.variants||[]).filter(item=>item.id!==variant.id&&item.status==='verified');
    const selectedAutomatically=selection.get(key(component))?.automatic&&variant.status==='verified'&&variant.id!==component.defaultVariantId;
    return `<article class="mh-component"><header><label class="mh-component-title"><input type="checkbox" data-hub-include="${esc(component.id)}" ${included?'checked':''} ${busy?'disabled':''}><span><strong>${esc(name)}</strong><small>${esc(tr(component.required===false?'optional':'required'))}</small></span></label>${badge(variantStatus(variant))}</header>
      <div class="mh-component-fields">${component.variants.length>1?`<label><span>${tr('variant')}</span><select data-hub-variant="${esc(component.id)}" ${busy?'disabled':''}>${component.variants.map(item=>`<option value="${esc(item.id)}" ${item.id===variant.id?'selected':''}>${esc(item.label||item.filename)} · ${esc(tr(variantStatus(item)))}</option>`).join('')}</select></label>`:`<div class="mh-single-variant"><span>${tr('variant')}</span><strong>${esc(variant.label||variant.id)}</strong></div>`}<div class="mh-file"><strong>${esc(variant.filename)}</strong><small>${esc(bytes(variant.sizeBytes))}${variant.repo?' · '+esc(variant.repo):''}</small></div></div>
      ${selectedAutomatically?`<p class="mh-selection-note">${tr('existingVariantSelected')}</p>`:''}
      ${alternatives.length?`<div class="mh-alternatives"><span>${tr('existingAlternatives')}</span>${alternatives.map(item=>`<button type="button" class="button" data-hub-existing-variant="${esc(component.id)}" data-value="${esc(item.id)}" ${busy?'disabled':''}>${esc(tr('useExistingVariant',{variant:item.label||item.filename}))}</button>`).join('')}</div>`:''}
      ${variant.matches?.length?matchesView(variant):(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr(variant.status==='verified'?'verifiedHelp':variant.status==='conflict'?'matchMismatch':'presentHelp')}</span>${variant.installedPaths.map(path=>`<code>${esc(typeof path==='string'?path:path.path)}</code>`).join('')}</p>`:''}
      ${!present&&variant.status!=='outside-paths'?`<label class="mh-destination"><span>${tr('destination')}</span>${variant.destinations?.length?`<select data-hub-destination="${esc(component.id)}" ${busy?'disabled':''}>${variant.destinations.map(item=>`<option value="${esc(item.id)}" ${item.id===destination?.id?'selected':''}>${esc(item.path)}</option>`).join('')}</select>`:`<small class="mh-warning">${tr('noDestination')}</small>`}</label>`:''}
      ${variant.status==='outside-paths'?`<p class="mh-outside-help">${tr('outsideHelp')} <a href="#comfy/launcher">${tr('openLauncher')} ↗</a></p>`:''}
      ${!present&&variant.candidateCount>0?`<p class="mh-candidate-help">${esc(tr('candidateHelp',{count:variant.candidateCount}))}</p>`:''}
      <footer>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>`:''}${['gated','unavailable'].includes(variant.remoteStatus)?`<details class="mh-source-status"><summary>${esc(tr(variant.remoteStatus))}</summary><p>${tr('sourceStatusHelp')}</p>${variant.remoteReason?`<p>${esc(variant.remoteReason)}</p>`:''}</details>`:''}${variant.status==='conflict'?`<span class="mh-warning">${tr('conflictHelp')}</span>`:''}</footer>${variant.presetCompatible===false?`<p class="mh-variant-note">${tr('manualVariant')}</p>`:''}${variant.note&&variant.presetCompatible!==false?`<p class="mh-variant-note">${esc(variant.note)}</p>`:''}</article>`;
  }
  function detail(){
    const bundle=selected();if(!bundle)return `<header class="mh-detail-heading"><h2>${tr('bundleDetails')}</h2></header>${statusView()}<div class="mh-detail-body" data-bundle-id=""><p class="mh-empty">${tr('chooseBundle')}</p><div data-hub-jobs>${jobView()}</div></div>`;
    const included=(bundle.components||[]).map(choice).filter(item=>item.included&&item.variant),outside=included.some(item=>item.variant.status==='outside-paths'),canReview=included.length>0&&!outside&&included.every(item=>!!item.destination);
    return `<header class="mh-detail-heading"><div><h2>${esc(bundle.name)}</h2><span class="mh-eyebrow">${esc(bundle.family||'')}</span></div>${bundleBadge(bundle)}</header>
      ${statusView()}<div class="mh-detail-body" data-bundle-id="${esc(bundle.id)}"><div data-hub-jobs>${jobView()}</div>
        <p class="mh-summary">${esc(bundle.summary||'')}</p><p class="mh-availability-help">${tr('availabilityHelp')}</p>
        <div class="mh-sources"><span>${tr('officialSources')}</span>${sources(bundle)}</div>
        ${bundle.dependencies?.length?`<div class="mh-dependencies">${bundle.dependencies.map(item=>`<p>${esc(typeof item==='string'?item:item.label||item.name||item.message||'')}${safeUrl(item?.url)?` <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>`:''}</p>`).join('')}</div>`:''}
        ${locationsView()}<section class="mh-discovery"><div><strong>${tr('alreadyHaveFiles')}</strong><p>${tr('discoveryHelp')}</p></div><div>${button('check-existing','checkExisting',busy||loading||!included.length)}${button('browse-existing','browseExisting',busy||loading||!included.length)}</div></section>
        ${discoveryNote?`<p class="mh-discovery-note" role="status">${esc(discoveryNote)}</p>`:''}<div class="mh-components">${(bundle.components||[]).map(componentView).join('')}</div>
      </div><footer class="mh-detail-actions"><p>${tr(outside?'outsideReviewHelp':'reviewHelp')}</p>${button('review','reviewDownloads',busy||loading||!canReview,true)}</footer>`;
  }
  function statusView(){
    return `${progressMessage?`<p class="mh-checking" role="status">${esc(tr(progressMessage))}</p>`:''}${error?`<div class="mh-error" role="alert">${esc(error)}${errorCode==='existing-outside-model-paths'?` <a href="#comfy/launcher">${tr('openLauncher')} ↗</a>`:''}${errorUrl?` <a href="${esc(errorUrl)}" target="_blank" rel="noopener noreferrer">${tr('officialSource')} ↗</a>`:''}</div>`:''}`;
  }
  function jobView(){
    const relevant=jobs.filter(job=>job.environmentId===environmentId&&(activeStatuses.has(job.status)||['failed','interrupted','canceled'].includes(job.status)&&job.retryable));
    if(!relevant.length)return '';
    return `<section class="mh-jobs" aria-label="${tr('activeDownloads')}"><header><h3>${tr('activeDownloads')}</h3><a href="#tasks/all?domain=comfy&amp;scope=comfy-model-downloads">${tr('tasks')} ↗</a></header>${relevant.map(job=>{
      const progress=Number.isFinite(job.totalBytes)&&job.totalBytes>0?Math.min(100,Math.max(0,(job.bytes||0)/job.totalBytes*100)):null,active=activeStatuses.has(job.status),resumable=!active&&job.retryable&&job.resumeAvailable===true;
      const engine=job.transfer?.engine==='aria2'?'aria2Downloader':job.transfer?.engine==='builtin'?'builtinDownloader':'';
      const transfer=engine?`<p class="mh-job-transfer">${esc(tr(engine))}${engine==='aria2Downloader'&&job.transfer.resumed===true?' · '+esc(tr(active?'resumingDownload':'resumedDownload')):''}</p>`:'';
      const retryHelp=!active&&job.retryable?`<p class="mh-job-retry-help">${resumable?`<strong>${esc(tr('resumeAvailable'))}</strong> · `:''}${esc(tr(resumable?'retryResumeHelp':'retryRestartHelp'))}</p>`:'';
      return `<article><div class="mh-job-heading"><strong>${esc(job.title||job.currentFile||tr('download'))}</strong>${badge(job.status)}</div><p>${esc(typeof job.currentFile==='string'?job.currentFile:job.currentFile?.filename||'')}${job.totalBytes?' · '+esc(bytes(job.bytes||0))+' / '+esc(bytes(job.totalBytes)):''}</p>${transfer}${active?`<progress max="100" ${progress===null?'':`value="${progress}"`} aria-label="${esc(job.title||tr('download'))}"></progress>`:''}${job.error?`<p class="mh-error">${esc(typeof job.error==='string'?job.error:job.error.message)}</p>`:''}${retryHelp}<div class="mh-job-actions">${active?button('cancel-job',job.status==='canceling'?'canceling':'cancel',busy||job.status==='canceling',false,job.id):job.retryable?button('retry-job',resumable?'resumeDownload':'retry',busy,false,job.id):''}</div></article>`;
    }).join('')}</section>`;
  }
  function paint(preserveLibraryScroll=true){
    if(!host?.isConnected)return;
    const previousList=preserveLibraryScroll?host.querySelector('.mh-bundles'):null,scrollTop=previousList?.scrollTop||0,scrollLeft=previousList?.scrollLeft||0;
    const previousDetail=preserveLibraryScroll?host.querySelector('.mh-detail-body'):null,detailScroll=previousDetail?.dataset.bundleId===selectedId?previousDetail.scrollTop:0;
    const focus=document.activeElement,field=focus?.dataset.hubSearch!==undefined?'[data-hub-search]':focus?.dataset.hubFamily!==undefined?'[data-hub-family]':null,start=focus?.selectionStart,end=focus?.selectionEnd;
    const visible=bundles.filter(bundle=>(!family||bundle.family===family)&&(!query||[bundle.name,bundle.family,bundle.summary,...(bundle.components||[]).flatMap(item=>(item.variants||[]).map(v=>v.filename))].join(' ').toLowerCase().includes(query.toLowerCase())));
    const library=`<div class="mh-filters"><input type="search" data-hub-search aria-label="${tr('search')}" placeholder="${tr('search')}" value="${esc(query)}"><select data-hub-family aria-label="${tr('family')}"><option value="">${tr('allFamilies')}</option>${[...new Set(bundles.map(b=>b.family).filter(Boolean))].sort().map(value=>`<option value="${esc(value)}" ${family===value?'selected':''}>${esc(value)}</option>`).join('')}</select><p class="mh-intro">${tr('intro')}</p>${loading?`<span class="mh-loading" role="status">${tr('loading')}</span>`:''}</div>
      <nav class="mh-bundles" aria-label="${tr('bundles')}">${visible.map(bundle=>`<button type="button" data-model-hub="select" data-value="${esc(bundle.id)}" aria-pressed="${bundle.id===selectedId}" ${busy?'disabled':''}><span><strong>${esc(bundle.name)}</strong><small>${esc(bundle.family||'')}${bundle.role?' · '+esc(tr(bundle.role)):''}</small></span>${bundleBadge(bundle)}</button>`).join('')||`<p class="mh-empty">${tr(loading?'loading':'noResults')}</p>`}</nav>`;
    const catalogActions=`<button type="button" class="button mh-header-action" data-model-hub="refresh" ${loading||busy?'disabled':''} aria-label="${esc(tr('refresh'))}" title="${esc(tr('refresh'))}">${icon('rotate-ccw')}</button><a class="button mh-header-action" href="#activity/all?domain=comfy&amp;scope=comfy-model-downloads" aria-label="${esc(tr('activity'))}" title="${esc(tr('activity'))}">${icon('history')}</a>`;
    host.innerHTML=`<section class="mh-hub"><div class="mh-layout" ${catalogPanel.layoutAttributes()}>${catalogPanel.render({id:'mh-library',content:library,actions:catalogActions,className:'mh-library'})}<section class="mh-detail" aria-label="${tr('bundleDetails')}">${detail()}</section></div></section>`;
    catalogPanel.restore(host);
    host.querySelector('[data-hub-locations]')?.addEventListener('toggle',event=>{locationsOpen=event.currentTarget.open;});
    if(field){const next=host.querySelector(field);next?.focus();if(start!=null&&next?.setSelectionRange)next.setSelectionRange(start,end);}
    if(previousList){const list=host.querySelector('.mh-bundles');list.scrollTop=scrollTop;list.scrollLeft=scrollLeft;}
    const detailBody=host.querySelector('.mh-detail-body');if(detailBody)detailBody.scrollTop=detailScroll;
  }
  function closeReview(){dialog?.close?.();dialog?.remove();dialog=null;review=null;host?.querySelector('[data-model-hub="review"]')?.focus();}
  function showReview(){
    if(!review||!host?.isConnected)return;dialog=document.createElement('dialog');dialog.className='mh-review';dialog.setAttribute('aria-labelledby','mh-review-title');
    dialog.innerHTML=`<header><div><h2 id="mh-review-title">${tr('reviewTitle')}</h2><p>${esc(selected()?.name||'')}</p></div>${button('close-review','close')}</header><div class="mh-review-body"><p>${tr('reviewExplained')}</p>${review.files.every(file=>file.status==='existing')?`<p class="mh-verified-notice" role="status">${tr('allPresent')}</p>`:''}${(review.warnings||[]).map(warning=>`<p class="mh-warning">${esc(warning)}</p>`).join('')}<div class="mh-review-total"><strong>${tr('downloadSize')}</strong><span>${esc(bytes(review.downloadSize))}</span></div>${review.files.map(file=>`<article><div><strong>${esc(file.filename)}</strong>${badge(file.status==='existing'?'verified':'download')}</div><p>${safeUrl(file.sourceUrl)?`<a href="${esc(safeUrl(file.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(file.repo||tr('officialFile'))} ↗</a>`:esc(file.repo||'')} · ${esc(bytes(file.sizeBytes))}</p><code>${esc(file.destination)}</code><details><summary>${tr('verification')}</summary><p>SHA256 <code>${esc(file.sha256)}</code></p><p>${tr('revision')} <code>${esc(file.revision)}</code></p></details></article>`).join('')}</div><footer>${button('close-review','cancel')}${button('start','startDownloads',!review.files.some(file=>file.status==='download'),true)}</footer>`;
    dialog.addEventListener('click',event=>{const action=event.target.closest('[data-model-hub]')?.dataset.modelHub;if(action==='close-review'&&!busy)closeReview();if(action==='start')void start();});
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)closeReview();});host.append(dialog);dialog.showModal?.();
  }
  async function refresh(){
    if(!environmentId||loading||busy||dialog||!host?.isConnected)return;const own=epoch;loading=true;error='';errorUrl='';errorCode='';paint();
    try{const data=await api(route('?environmentId='+encodeURIComponent(environmentId)));if(own!==epoch)return;if(!Array.isArray(data?.bundles)||data.bundles.some(bundle=>typeof bundle.id!=='string'||!Array.isArray(bundle.components)))throw new Error(tr('invalidResponse'));bundles=data.bundles;inventory=data.inventory||null;discoveryNote='';jobs=Array.isArray(data.jobs)?data.jobs:jobs;if(!bundles.some(b=>b.id===selectedId))selectedId=bundles[0]?.id||'';}
    catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}
    finally{if(own===epoch){loading=false;paint();}}
  }
  async function run(action,message=''){if(busy)return;const own=epoch;busy=true;error='';errorUrl='';errorCode='';progressMessage=message;paint();try{await action(own);}catch(failure){if(own===epoch&&failure.name!=='AbortError'){error=failure.message;errorUrl=safeUrl(failure.sourceUrl);errorCode=failure.code||'';}}finally{if(own===epoch){busy=false;progressMessage='';paint();}}}
  async function checkExisting(browse=false){
    if(busy||loading||dialog||!selected())return;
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
    if(!selected()||review||loading||selected().components.some(component=>{const item=choice(component);return item.included&&item.variant?.status==='outside-paths';}))return;
    const files=selected().components.flatMap(component=>{const item=choice(component);return item.included&&item.variant?[{componentId:component.id,variantId:item.variant.id,...(item.destination?{destinationId:item.destination.id}:{})}]:[];});if(!files.length)return;
    const bundleId=selectedId;await run(async own=>{const data=await api(route('/review'),{environmentId,bundleId,files});if(own!==epoch)return;if(!data?.reviewId||data.environmentId!==environmentId||data.bundleId!==bundleId||!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now()||!Array.isArray(data.files)||data.files.length!==files.length||new Set(data.files.map(file=>file.componentId)).size!==files.length||data.files.some(file=>!files.some(selected=>selected.componentId===file.componentId&&selected.variantId===file.variantId)||!['download','existing'].includes(file.status)||typeof file.destination!=='string'||!file.destination||!/^[a-f0-9]{64}$/i.test(file.sha256)||!/^[a-f0-9]{40}$/i.test(file.revision)||!Number.isSafeInteger(file.sizeBytes)||file.sizeBytes<=0))throw new Error(tr('invalidResponse'));review=data;},'checkingFiles');if(review)showReview();
  }
  async function start(){
    if(busy||!dialog||!review||!review.files.some(file=>file.status==='download'))return;
    if(Date.parse(review.expiresAt)<=Date.now()){closeReview();error=tr('reviewExpired');paint();return;}
    const own=epoch,reviewId=review.reviewId;busy=true;for(const button of dialog.querySelectorAll('button'))button.disabled=true;
    try{const data=await api(route('/downloads'),{reviewId});if(own!==epoch)return;if(!data.job?.id)throw new Error(tr('invalidResponse'));jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];closeReview();toast(tr('started'));}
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
  function mount(element,{environmentId:id,environment}={}){
    unmount();host=element;const next=id||environment?.id||'';if(environmentId!==next){bundles=[];selection.clear();jobs=[];inventory=null;locationsOpen=false;}environmentId=next;events=new AbortController();error='';errorUrl='';errorCode='';discoveryNote='';
    host.addEventListener('click',event=>{const existing=event.target.closest('[data-hub-existing-variant]');if(existing){useExistingVariant(existing);return;}const target=event.target.closest('[data-model-hub]');if(!target||target.disabled||target.closest('dialog'))return;const action=target.dataset.modelHub,value=target.dataset.value;if(action==='select'){selectedId=value;discoveryNote='';paint();}if(action==='refresh')void refresh();if(action==='check-existing')void checkExisting();if(action==='browse-existing')void checkExisting(true);if(action==='review')void prepare();if(['cancel-job','retry-job'].includes(action))void run(async own=>{const data=await api(route('/jobs/'+encodeURIComponent(value)+(action==='cancel-job'?'/cancel':'/retry')),{});if(own===epoch&&data.job)jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];});},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-hub-search]')){query=event.target.value;paint();}},{signal:events.signal});
    host.addEventListener('change',event=>{if(busy)return;const input=event.target;if(input.matches('[data-hub-family]')){family=input.value;paint();return;}const id=input.dataset.hubVariant||input.dataset.hubDestination||input.dataset.hubInclude,component=selected()?.components.find(item=>item.id===id);if(!component)return;const item=choice(component),value={variantId:item.variant?.id,destinationId:item.destination?.id,included:item.included};if(input.dataset.hubVariant){value.variantId=input.value;value.destinationId='';}if(input.dataset.hubDestination)value.destinationId=input.value;if(input.dataset.hubInclude)value.included=input.checked;selection.set(key(component),value);paint();},{signal:events.signal});
    paint(false);catalogPanel.mount(host,{signal:events.signal});void refresh();poll=setInterval(()=>void pollJobs(),2000);poll?.unref?.();
  }
  return{mount,unmount,refresh,selectBundle(id){selectedId=id;query='';family='';if(host?.isConnected)paint();}};
}
