import {t} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import './locales/comfy-model-hub.js';

const tr=(key,values)=>t('comfyModelHub.'+key,values);
const activeStatuses=new Set(['queued','running','canceling']);
const bytes=value=>Number.isFinite(value)&&value>=0?value>=1024**3?(value/1024**3).toFixed(1)+' GiB':value>=1024**2?(value/1024**2).toFixed(1)+' MiB':Math.round(value/1024)+' KiB':tr('sizeUnchecked');
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};

export function createComfyModelHub({api,esc,toast=()=>{},navigate=()=>{},chooseFolder,folderPicker}={}){
  let host=null,events=null,epoch=0,environmentId='',bundles=[],selectedId='',query='',family='',selection=new Map(),jobs=[],loading=false,busy=false,error='',errorUrl='',errorCode='',progressMessage='',dialog=null,review=null,poll=null,polling=false,inventory=null,discoveryNote='',locationsOpen=false;
  const picker=folderPicker||createFolderPicker({esc});
  const pickFolder=chooseFolder||(options=>picker.choose(options));
  const route=path=>'/model-hub'+path;
  const selected=()=>bundles.find(bundle=>bundle.id===selectedId);
  const key=(component)=>selectedId+':'+component.id;
  function choice(component){
    const stored=selection.get(key(component)),variant=component.variants?.find(item=>item.id===stored?.variantId)||component.variants?.find(item=>item.id===component.defaultVariantId)||component.variants?.[0];
    const destination=variant?.destinations?.find(item=>item.id===stored?.destinationId)||variant?.destinations?.find(item=>item.id===variant.destinationId)||variant?.destinations?.[0];
    return{variant,destination,included:stored?.included??component.required!==false};
  }
  const button=(action,label,disabled=false,primary=false,value='')=>`<button type="button" class="button${primary?' primary':''}" data-model-hub="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  const badge=status=>`<span class="mh-badge" data-status="${esc(status||'unknown')}">${esc(tr(status||'unknown'))}</span>`;
  const variantStatus=variant=>variant?.status==='missing'&&variant.candidateCount>0?'candidates':variant?.status||'unknown';
  function bundleStatus(bundle){const values=(bundle.components||[]).filter(item=>item.required!==false).map(item=>choiceForBundle(bundle,item));return values.length&&values.every(value=>value==='verified')?'verified':values.some(value=>value==='outside-paths')?'outside-paths':values.length&&values.every(value=>['present','verified'].includes(value))?'present':values.some(value=>value==='conflict')?'conflict':values.includes('missing')?values.some(value=>['present','verified'].includes(value))?'partial':'missing':'unknown';}
  function choiceForBundle(bundle,component){const stored=selection.get(bundle.id+':'+component.id);return variantStatus(component.variants?.find(v=>v.id===stored?.variantId)||component.variants?.find(v=>v.id===component.defaultVariantId)||component.variants?.[0]);}
  function sources(bundle){return(bundle.sources||[]).map(source=>{const url=safeUrl(source.url);return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source.label||source.author||tr('officialSource'))} ↗</a>`:'';}).join('');}
  function locationsView(){
    if(!inventory)return '';
    const folders=Array.isArray(inventory.folders)?inventory.folders:[],manual=Array.isArray(inventory.manualFolders)?inventory.manualFolders:[],warnings=Array.isArray(inventory.warnings)?inventory.warnings:[];
    return `<details class="mh-locations" data-hub-locations ${locationsOpen?'open':''}><summary><strong>${tr('searchedLocations')}</strong><span>${esc(tr('locationCount',{count:new Set(folders.map(item=>item.path)).size}))}${inventory.configSource?' · '+esc(tr(inventory.configSource==='running'?'runningPaths':'presetPaths')):''}${inventory.presetName?' · '+esc(inventory.presetName):''}</span></summary><div class="mh-locations-body"><p>${tr('locationsHelp')}</p><dl>${folders.map(item=>`<div><dt>${esc(item.label||item.role)}</dt><dd><code>${esc(item.path)}</code></dd></div>`).join('')}</dl>${manual.length?`<h4>${tr('manualFolders')}</h4><p>${tr('manualFoldersHelp')}</p>${manual.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${inventory.extraConfigFiles?.length?`<h4>${tr('extraConfigurations')}</h4>${inventory.extraConfigFiles.map(item=>`<code>${esc(typeof item==='string'?item:item.path)}</code>`).join('')}`:''}${warnings.map(value=>`<p class="mh-warning">${esc(typeof value==='string'?value:value.message)}</p>`).join('')}<a class="button" href="#comfy/launcher">${tr('openLauncher')}</a></div></details>`;
  }
  function matchesView(variant){
    const matches=Array.isArray(variant.matches)?variant.matches:[];
    if(!matches.length)return '';
    return `<ul class="mh-matches">${matches.map(match=>`<li data-match="${esc(match.match)}"><div><span>${esc(tr(match.match==='sha256'?(match.configured?'matchVerified':'matchOutside'):match.match==='mismatch'?'matchMismatch':'matchFilename'))}</span>${match.match==='sha256'&&match.configured&&String(match.path).split(/[\\/]/).at(-1).toLowerCase()!==String(variant.filename).toLowerCase()?`<small>${tr('renamedFile')}</small>`:''}</div><code>${esc(match.path)}</code>${match.sha256||match.match==='mismatch'?`<details><summary>${tr('fileComparison')}</summary><dl><dt>${tr('localFile')}</dt><dd>${Number.isSafeInteger(match.sizeBytes)?`<span>${esc(match.sizeBytes.toLocaleString())} bytes</span>`:''}${match.sha256?`<code>SHA256 ${esc(match.sha256)}</code>`:''}</dd><dt>${tr('officialFile')}</dt><dd>${Number.isSafeInteger(variant.sizeBytes)?`<span>${esc(variant.sizeBytes.toLocaleString())} bytes</span>`:''}${variant.sha256?`<code>SHA256 ${esc(variant.sha256)}</code>`:''}</dd></dl></details>`:''}</li>`).join('')}</ul>`;
  }
  function componentView(component){
    const {variant,destination,included}=choice(component);if(!variant)return '';
    const url=safeUrl(variant.sourceUrl),present=['present','verified'].includes(variant.status),name=component.label||component.role;
    return `<article class="mh-component"><header><label class="mh-component-title"><input type="checkbox" data-hub-include="${esc(component.id)}" ${included?'checked':''} ${busy?'disabled':''}><span><strong>${esc(name)}</strong><small>${esc(tr(component.required===false?'optional':'required'))}</small></span></label>${badge(variantStatus(variant))}</header>
      <div class="mh-component-fields">${component.variants.length>1?`<label><span>${tr('variant')}</span><select data-hub-variant="${esc(component.id)}" ${busy?'disabled':''}>${component.variants.map(item=>`<option value="${esc(item.id)}" ${item.id===variant.id?'selected':''}>${esc(item.label||item.filename)}</option>`).join('')}</select></label>`:`<div class="mh-single-variant"><span>${tr('variant')}</span><strong>${esc(variant.label||variant.id)}</strong></div>`}<div class="mh-file"><strong>${esc(variant.filename)}</strong><small>${esc(bytes(variant.sizeBytes))}${variant.repo?' · '+esc(variant.repo):''}</small></div></div>
      ${variant.matches?.length?matchesView(variant):(variant.installedPaths||[]).length?`<p class="mh-path"><span>${tr(variant.status==='verified'?'verifiedHelp':variant.status==='conflict'?'matchMismatch':'presentHelp')}</span>${variant.installedPaths.map(path=>`<code>${esc(typeof path==='string'?path:path.path)}</code>`).join('')}</p>`:''}
      ${!present&&variant.status!=='outside-paths'?`<label class="mh-destination"><span>${tr('destination')}</span>${variant.destinations?.length?`<select data-hub-destination="${esc(component.id)}" ${busy?'disabled':''}>${variant.destinations.map(item=>`<option value="${esc(item.id)}" ${item.id===destination?.id?'selected':''}>${esc(item.path)}</option>`).join('')}</select>`:`<small class="mh-warning">${tr('noDestination')}</small>`}</label>`:''}
      ${variant.status==='outside-paths'?`<p class="mh-outside-help">${tr('outsideHelp')} <a href="#comfy/launcher">${tr('openLauncher')} ↗</a></p>`:''}
      ${!present&&variant.candidateCount>0?`<p class="mh-candidate-help">${esc(tr('candidateHelp',{count:variant.candidateCount}))}</p>`:''}
      <footer>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>`:''}${['gated','unavailable'].includes(variant.remoteStatus)?`<span class="mh-warning">${esc(tr(variant.remoteStatus))}</span>`:''}${variant.status==='conflict'?`<span class="mh-warning">${tr('conflictHelp')}</span>`:''}${present&&!destination?`<span class="mh-warning">${tr('noDestination')}</span>`:''}</footer>${variant.presetCompatible===false?`<p class="mh-variant-note">${tr('manualVariant')}</p>`:''}${variant.note&&variant.presetCompatible!==false?`<p class="mh-variant-note">${esc(variant.note)}</p>`:''}</article>`;
  }
  function detail(){
    const bundle=selected();if(!bundle)return `<p class="mh-empty">${tr('chooseBundle')}</p>`;
    const included=(bundle.components||[]).map(choice).filter(item=>item.included&&item.variant),outside=included.some(item=>item.variant.status==='outside-paths'),canReview=included.length>0&&!outside&&included.every(item=>!!item.destination);
    return `<header class="mh-detail-heading"><div><span class="mh-eyebrow">${esc(bundle.family||'')}</span><h2>${esc(bundle.name)}</h2><p>${esc(bundle.summary||'')}</p></div>${badge(bundleStatus(bundle))}</header><div class="mh-sources"><span>${tr('officialSources')}</span>${sources(bundle)}</div>${bundle.dependencies?.length?`<div class="mh-dependencies">${bundle.dependencies.map(item=>`<p>${esc(typeof item==='string'?item:item.label||item.name||item.message||'')}${safeUrl(item?.url)?` <a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>`:''}</p>`).join('')}</div>`:''}<section class="mh-discovery"><div><strong>${tr('alreadyHaveFiles')}</strong><p>${tr('discoveryHelp')}</p></div><div>${button('check-existing','checkExisting',busy||loading||!included.length)}${button('browse-existing','browseExisting',busy||loading||!included.length)}</div></section>${discoveryNote?`<p class="mh-discovery-note" role="status">${esc(discoveryNote)}</p>`:''}<div class="mh-components">${(bundle.components||[]).map(componentView).join('')}</div><div class="mh-detail-actions"><p>${tr(outside?'outsideReviewHelp':'reviewHelp')}</p>${button('review','reviewDownloads',busy||loading||!canReview,true)}</div>`;
  }
  function jobView(){
    const relevant=jobs.filter(job=>job.environmentId===environmentId&&(activeStatuses.has(job.status)||['failed','interrupted'].includes(job.status)&&job.retryable));
    if(!relevant.length)return '';
    return `<section class="mh-jobs" aria-label="${tr('activeDownloads')}"><header><h3>${tr('activeDownloads')}</h3><a href="#tasks/all?domain=comfy&amp;scope=comfy-model-downloads">${tr('tasks')} ↗</a></header>${relevant.map(job=>{const progress=Number.isFinite(job.totalBytes)&&job.totalBytes>0?Math.min(100,Math.max(0,(job.bytes||0)/job.totalBytes*100)):null;return `<article><div class="mh-job-heading"><strong>${esc(job.title||job.currentFile||tr('download'))}</strong>${badge(job.status)}</div><p>${esc(typeof job.currentFile==='string'?job.currentFile:job.currentFile?.filename||'')}${job.totalBytes?' · '+esc(bytes(job.bytes||0))+' / '+esc(bytes(job.totalBytes)):''}</p>${activeStatuses.has(job.status)?`<progress max="100" ${progress===null?'':`value="${progress}"`} aria-label="${esc(job.title||tr('download'))}"></progress>`:''}${job.error?`<p class="mh-error">${esc(typeof job.error==='string'?job.error:job.error.message)}</p>`:''}<div class="mh-job-actions">${activeStatuses.has(job.status)?button('cancel-job',job.status==='canceling'?'canceling':'cancel',busy||job.status==='canceling',false,job.id):job.retryable?button('retry-job','retry',busy,false,job.id):''}</div></article>`;}).join('')}</section>`;
  }
  function paint(){
    if(!host?.isConnected)return;
    const focus=document.activeElement,field=focus?.dataset.hubSearch!==undefined?'[data-hub-search]':focus?.dataset.hubFamily!==undefined?'[data-hub-family]':null,start=focus?.selectionStart,end=focus?.selectionEnd;
    const visible=bundles.filter(bundle=>(!family||bundle.family===family)&&(!query||[bundle.name,bundle.family,bundle.summary,...(bundle.components||[]).flatMap(item=>(item.variants||[]).map(v=>v.filename))].join(' ').toLowerCase().includes(query.toLowerCase())));
    host.innerHTML=`<section class="mh-hub"><header class="mh-toolbar"><div><p>${tr('intro')}</p>${loading?`<span role="status">${tr('loading')}</span>`:''}</div><div>${button('refresh','refresh',loading||busy)}<a class="button" href="#activity/all?domain=comfy&amp;scope=comfy-model-downloads">${tr('activity')}</a></div></header>${locationsView()}${progressMessage?`<p class="mh-checking" role="status">${esc(tr(progressMessage))}</p>`:''}${error?`<div class="mh-error" role="alert">${esc(error)}${errorCode==='existing-outside-model-paths'?` <a href="#comfy/launcher">${tr('openLauncher')} ↗</a>`:''}${errorUrl?` <a href="${esc(errorUrl)}" target="_blank" rel="noopener noreferrer">${tr('officialSource')} ↗</a>`:''}</div>`:''}<div class="mh-layout"><aside class="mh-library" aria-label="${tr('bundles')}"><div class="mh-filters"><input type="search" data-hub-search aria-label="${tr('search')}" placeholder="${tr('search')}" value="${esc(query)}"><select data-hub-family aria-label="${tr('family')}"><option value="">${tr('allFamilies')}</option>${[...new Set(bundles.map(b=>b.family).filter(Boolean))].sort().map(value=>`<option value="${esc(value)}" ${family===value?'selected':''}>${esc(value)}</option>`).join('')}</select></div><nav class="mh-bundles">${visible.map(bundle=>`<button type="button" data-model-hub="select" data-value="${esc(bundle.id)}" aria-pressed="${bundle.id===selectedId}" ${busy?'disabled':''}><span><strong>${esc(bundle.name)}</strong><small>${esc(bundle.family||'')}${bundle.role?' · '+esc(tr(bundle.role)):''}</small></span>${badge(bundleStatus(bundle))}</button>`).join('')||`<p class="mh-empty">${tr(loading?'loading':'noResults')}</p>`}</nav></aside><section class="mh-detail" aria-label="${tr('bundleDetails')}">${detail()}</section></div><div data-hub-jobs>${jobView()}</div></section>`;
    host.querySelector('[data-hub-locations]')?.addEventListener('toggle',event=>{locationsOpen=event.currentTarget.open;});
    if(field){const next=host.querySelector(field);next?.focus();if(start!=null&&next?.setSelectionRange)next.setSelectionRange(start,end);}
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
  function unmount(){epoch++;events?.abort();events=null;picker.cancel();clearInterval(poll);poll=null;closeReview();host=null;loading=false;busy=false;polling=false;progressMessage='';}
  function mount(element,{environmentId:id,environment}={}){
    unmount();host=element;const next=id||environment?.id||'';if(environmentId!==next){bundles=[];selection.clear();jobs=[];inventory=null;locationsOpen=false;}environmentId=next;events=new AbortController();error='';errorUrl='';errorCode='';discoveryNote='';
    host.addEventListener('click',event=>{const target=event.target.closest('[data-model-hub]');if(!target||target.disabled||target.closest('dialog'))return;const action=target.dataset.modelHub,value=target.dataset.value;if(action==='select'){selectedId=value;discoveryNote='';paint();}if(action==='refresh')void refresh();if(action==='check-existing')void checkExisting();if(action==='browse-existing')void checkExisting(true);if(action==='review')void prepare();if(['cancel-job','retry-job'].includes(action))void run(async own=>{const data=await api(route('/jobs/'+encodeURIComponent(value)+(action==='cancel-job'?'/cancel':'/retry')),{});if(own===epoch&&data.job)jobs=[data.job,...jobs.filter(job=>job.id!==data.job.id)];});},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-hub-search]')){query=event.target.value;paint();}},{signal:events.signal});
    host.addEventListener('change',event=>{if(busy)return;const input=event.target;if(input.matches('[data-hub-family]')){family=input.value;paint();return;}const id=input.dataset.hubVariant||input.dataset.hubDestination||input.dataset.hubInclude,component=selected()?.components.find(item=>item.id===id);if(!component)return;const item=choice(component),value={variantId:item.variant?.id,destinationId:item.destination?.id,included:item.included};if(input.dataset.hubVariant){value.variantId=input.value;value.destinationId='';}if(input.dataset.hubDestination)value.destinationId=input.value;if(input.dataset.hubInclude)value.included=input.checked;selection.set(key(component),value);paint();},{signal:events.signal});
    paint();void refresh();poll=setInterval(()=>void pollJobs(),2000);poll?.unref?.();
  }
  return{mount,unmount,refresh,selectBundle(id){selectedId=id;query='';family='';if(host?.isConnected)paint();}};
}
