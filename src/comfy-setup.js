import { t } from './i18n.js';
import { createFolderPicker } from './folder-picker.js';
import './locales/comfy-setup.js';

const tr = (key, values) => t(`comfySetup.${key}`, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const guides = { portable:'https://docs.comfy.org/installation/comfyui_portable_windows', manual:'https://docs.comfy.org/installation/manual_install', review:'https://docs.comfy.org/installation/system_requirements' };
const reasonKeys = { 'windows-gpu':'reasonWindowsGpu', 'apple-silicon':'reasonAppleSilicon', linux:'reasonLinux', 'cpu-only':'reasonCpuOnly', 'unknown-gpu':'reasonUnknownGpu', 'unsupported-platform':'reasonUnsupported' };
const bytes = value => Number.isFinite(value) && value >= 0 ? `${(value / 1024 ** 3).toLocaleString(undefined,{maximumFractionDigits:1})} GiB` : tr('unknown');
const initial = () => ({ mode:'choice',id:'',editingOwnership:'external',path:'',name:'',python:'',pythonScope:'',port:'8188',inspection:null,inspectedPath:'',inspectedPython:'',diskPath:'',system:null,busy:'',error:'',open:new Set(),managedTarget:'',managedName:'AWIW ComfyUI',managedPort:'8189',managedProfile:'',managed:{info:null,review:null,reviewForm:null,jobs:[],jobId:'',pollError:'',fromLauncher:false,environmentId:''} });
const managedActive = job => ['queued','running'].includes(job?.status);
const managedRetryable = job => ['failed','canceled','interrupted'].includes(job?.status);
const managedRecoveryBlocked = job => job?.failure?.retryable===false || ['installing','installation-running','installation-state-unknown'].includes(job?.vcRuntime?.status);
const managedVcRecheck = job => !job?.preparationOnly && managedRetryable(job) && ['installation-running','installation-state-unknown'].includes(job?.vcRuntime?.status)
  && ['managed-install-vc-runtime-running','managed-install-vc-runtime-unknown'].includes(job?.failure?.code);
const acceleratorActive = value => ['queued','running'].includes(value?.status);
const acceleratorRetryable = value => ['failed','interrupted'].includes(value?.status);
const managedPolling = job => managedActive(job) || acceleratorActive(job?.accelerators);
const managedFailureCodes = new Set(['disk-space','space-unavailable','permission','network','download-response','integrity','tool-missing','port-in-use','target-conflict','ownership','timeout','runtime-check','dependencies','command','canceled','interrupted','unknown',
  'vc-runtime-check','vc-runtime-download','vc-runtime-integrity','vc-runtime-newer','vc-runtime-canceled','vc-runtime-running','vc-runtime-unknown','vc-runtime-reboot','vc-runtime-install','vc-runtime-unsupported'].map(value=>'managed-install-'+value));
const safeGuide = (value, method) => {
  try { const url = new URL(value); if(url.protocol === 'https:' && url.hostname === 'docs.comfy.org' && !url.username && !url.password) return url.href; } catch {}
  return guides[method] || guides.review;
};

// This screen observes the automatic built-in preparation. Merely opening it
// never starts another install or changes an existing installation.
export function createComfySetup({ api, esc = escape, icon = () => '', toast = () => {}, onRegister, onInstalled, onChange = () => {}, chooseFolder, folderPicker, pollIntervalMs = 1500, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout, now = Date.now } = {}) {
  let state = initial(), generation = 0, pickerSequence = 0, pickerController, boundHost = null, boundSignal = null;
  let pollTimer, reviewTimer, pollSequence = 0, pollPending = false, managedLoadTask;
  const notifiedInstalls = new Set();
  const picker = folderPicker || createFolderPicker({ esc, icon });
  const pickFolder = chooseFolder || (options => picker.choose(options));
  const changed = () => {
    const scroller=boundHost?.querySelector?.('.comfy-live[data-comfy-setup]'),log=boundHost?.querySelector?.('.comfy-managed-log');
    const scrollTop=scroller?.scrollTop,logTop=log?.scrollTop;
    onChange();
    const nextScroller=boundHost?.querySelector?.('.comfy-live[data-comfy-setup]'),nextLog=boundHost?.querySelector?.('.comfy-managed-log');
    if(nextScroller&&Number.isFinite(scrollTop))nextScroller.scrollTop=scrollTop;
    if(nextLog&&Number.isFinite(logTop))nextLog.scrollTop=logTop;
  };
  const busy = () => Boolean(state.busy);
  const field = (key, label, value, extra = '') => `<label class="field"><span>${esc(tr(label))}</span><input data-csetup-field="${key}" value="${esc(value)}" ${extra} ${busy()?'disabled':''}></label>`;
  const button = (action, label, value = '', { primary = false, disabled = false } = {}) => `<button type="button" class="button${primary?' primary':''}" data-csetup-action="${action}" data-value="${esc(value)}"${disabled || busy()?' disabled':''}>${esc(tr(label))}</button>`;
  const link = (url, label) => `<a class="button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(tr(label))}</a>`;
  const fact = (label, value) => `<div><dt>${esc(tr(label))}</dt><dd>${esc(value || tr('unknown'))}</dd></div>`;
  const disclosure = (key, title, content) => `<details data-csetup-open="${key}"${state.open.has(key)?' open':''}><summary>${esc(tr(title))}</summary>${content}</details>`;
  const fresh = () => state.inspection && state.inspectedPath === state.path.trim() && state.inspectedPython === state.python.trim();
  const validPort = () => /^\d+$/.test(state.port) && Number(state.port) >= 1 && Number(state.port) <= 65535;
  const canRegister = () => fresh() && state.inspection.python?.exists === true && state.python.trim() && state.name.trim() && validPort();

  function issuesView(issues) {
    return issues?.length ? disclosure('issues','issues',`<ul class="comfy-setup-issues">${issues.map(issue=>{const key=`issue-${issue.code}`,message=tr(key);return `<li>${esc(message===`comfySetup.${key}`?issue.message || issue.code:message)}</li>`;}).join('')}</ul>`) : '';
  }
  function choices() {
    return `<header><h2>${esc(tr('title'))}</h2><p class="muted">${esc(tr('intro'))}</p></header><p class="comfy-setup-notice">${esc(tr('builtinRequired'))}</p><div class="comfy-setup-choices">${[['managed','managedChoice','managedChoiceHelp','download'],['existing','existing','existingHelp','folder']].map(([value,title,help,symbol])=>`<button type="button" class="comfy-setup-choice" data-csetup-action="mode" data-value="${value}">${icon(symbol)}<strong>${esc(tr(title))}</strong><span>${esc(tr(help))}</span></button>`).join('')}</div><div class="comfy-setup-manual-link">${button('mode','managedManualGuide','guide')}<span class="small muted">${esc(tr('guideHelp'))}</span></div>`;
  }
  function inspectionView() {
    const info = state.inspection;
    if(!info)return '';
    const paths = info.paths || {}, packages = info.customNodes || {}, launch = info.launch || {};
    const details = `<dl class="comfy-facts">${['models','input','output','user','customNodes'].map(key=>fact(key,paths[key])).join('')}</dl>${paths.extraModelConfigs?.length?`<h4>${esc(tr('extraConfigs'))}</h4><ul>${paths.extraModelConfigs.map(item=>`<li><code>${esc(item.path)}</code></li>`).join('')}</ul><p class="small muted">${esc(tr('configNote'))}</p>`:''}<p>${esc(tr('packages',{total:packages.total ?? 0,disabled:packages.disabled ?? 0}))}</p><ul class="comfy-setup-packages">${(packages.packages || []).map(item=>`<li><span>${esc(item.name)}</span><small>${esc(tr(item.disabled?'disabled':'enabled'))}</small></li>`).join('')}</ul>${packages.truncated?`<p class="small muted">${esc(tr('truncated'))}</p>`:''}${launch.scripts?.length || launch.flags?.length?`<h4>${esc(tr('launchInfo'))}</h4><p class="small muted">${esc(tr('launchNote'))}</p>${launch.flags?.length?`<pre>${esc(launch.flags.join(' '))}</pre>`:''}${(launch.scripts || []).map(script=>`<details><summary>${esc(script.name)}</summary><code>${esc(script.path)}</code><pre>${esc(script.text || '')}</pre></details>`).join('')}`:''}`;
    return `<section class="comfy-setup-inspection"><div class="toolbar"><h3>${esc(tr('analyzed'))}</h3><span class="status-pill">${esc(tr(['portable','venv','manual'].includes(info.installationType)?info.installationType:'unknown'))}</span></div><dl class="comfy-facts">${fact('root',info.root)}${fact('version',info.version)}${fact('python',info.python?.path)}${fact('customNodes',tr('packages',{total:packages.total ?? 0,disabled:packages.disabled ?? 0}))}</dl>${!info.python?.exists?`<p class="comfy-setup-notice" role="status">${esc(tr('pythonMissing'))}</p>`:''}${field('name','name',state.name,'maxlength="160" autocomplete="off"')}<div class="comfy-setup-disclosures">${disclosure('advanced','advanced',`<div class="comfy-setup-advanced">${field('python','python',state.python,'autocomplete="off" spellcheck="false" list="comfy-setup-python-options"')}<datalist id="comfy-setup-python-options">${(info.python?.candidates || []).map(item=>`<option value="${esc(item.path)}">${esc(item.source)}</option>`).join('')}</datalist><p class="small muted">${esc(tr('pythonHelp'))}</p>${button('inspect','analyze')}<div class="comfy-setup-port">${field('port','port',state.port,'type="number" min="1" max="65535" step="1"')}<p class="small muted">${esc(tr('portHelp'))}</p></div></div>`)}${disclosure('details','details',details)}${issuesView(info.issues)}</div><p class="comfy-setup-notice" data-csetup-analysis-warning${fresh()?' hidden':''}>${esc(tr('reanalyze'))}</p><div class="toolbar comfy-setup-register">${button('register',state.busy==='register'?'registering':state.id?'save':'register','',{primary:true,disabled:!canRegister()})}<span class="small muted">${esc(tr('registrationHelp'))}</span></div></section>`;
  }
  function existingView() {
    return `<header><h2>${esc(tr(state.id?'editTitle':'existingTitle'))}</h2><p class="muted">${esc(tr('pathHint'))}</p></header>${state.editingOwnership!=='internal'?`<p class="comfy-setup-notice">${esc(tr('externalSupportWarning'))}</p>`:''}<div class="comfy-setup-path">${field('path','path',state.path,'autocomplete="off" spellcheck="false" placeholder="'+esc(tr('pathPlaceholder'))+'"')}${button('browse','browse','path')}${button('inspect',state.busy==='inspect'?'analyzing':'analyze','',{primary:!state.inspection})}</div>${state.busy==='inspect'?`<p class="small muted" role="status">${esc(tr('analyzing'))}</p>`:''}${inspectionView()}`;
  }
  function hardwareView() {
    const system = state.system;
    if(!system)return '';
    const recommendation = system.recommendation || {}, method = ['portable','manual','review'].includes(recommendation.method)?recommendation.method:'review';
    const accelerator = {nvidia:'NVIDIA',amd:'AMD',intel:'Intel',apple:'Apple Silicon',cpu:'CPU'}[recommendation.accelerator];
    const targetGpu = (system.gpus || []).find(gpu=>gpu.vendor === recommendation.accelerator);
    const target = [accelerator,targetGpu?.name].filter(Boolean).join(' · ');
    const hardware = `<dl class="comfy-facts">${fact('os',[system.osName || system.platform,system.arch].filter(Boolean).join(' · '))}${fact('cpu',[system.cpu?.name,system.cpu?.cores?tr('cores',{count:system.cpu.cores}):''].filter(Boolean).join(' · '))}${fact('ram',bytes(system.memory?.totalBytes))}${fact('disk',system.storage?tr('freeDisk',{free:bytes(system.storage.freeBytes),total:bytes(system.storage.totalBytes)}):tr('unknown'))}</dl>${system.storage?.path?`<code>${esc(system.storage.path)}</code>`:''}<h4>${esc(tr('gpus'))}</h4>${system.gpus?.length?system.gpus.map(gpu=>`<article class="comfy-setup-gpu"><strong>${esc(gpu.name || tr('unknown'))}</strong><dl class="comfy-facts">${fact('vram',bytes(gpu.vramBytes))}${fact('driver',gpu.driverVersion)}</dl></article>`).join(''):`<p>${esc(tr('unknown'))}</p>`}${issuesView(system.issues)}`;
    return `<section class="comfy-setup-recommendation"><span class="small muted">${esc(tr('recommendation'))}</span><h3>${esc(tr({portable:'methodPortable',manual:'methodManual',review:'methodReview'}[method]))}</h3>${target?`<p class="small">${esc(tr('detectedTarget',{target}))}</p>`:''}<p>${esc(tr(reasonKeys[recommendation.reason] || 'reasonUnknownGpu'))}</p>${link(safeGuide(recommendation.guideUrl,method),'officialGuide')}${disclosure('hardware','hardware',hardware)}</section>`;
  }
  function guideView() {
    const method = state.system?.recommendation?.method, steps = method==='portable'?['portableStep1','portableStep2','portableStep3']:method==='manual'?['manualStep1','manualStep2','manualStep3']:['reviewStep1','reviewStep2'];
    return `<header><h2>${esc(tr('guideTitle'))}</h2></header><section class="comfy-setup-step"><h3>${esc(tr('systemStep'))}</h3><p class="muted">${esc(tr('systemHelp'))}</p><details data-csetup-open="disk"${state.open.has('disk')?' open':''}><summary>${esc(tr('diskPath'))}</summary><div class="comfy-setup-path">${field('diskPath','diskPath',state.diskPath,'autocomplete="off" spellcheck="false"')}${button('browse','browse','diskPath')}</div><p class="small muted">${esc(tr('diskHelp'))}</p></details><div class="toolbar">${button('system',state.busy==='system'?'systemChecking':'systemCheck','',{primary:!state.system})}</div>${state.busy==='system'?`<p role="status">${esc(tr('systemChecking'))}</p>`:''}${hardwareView()}</section><section class="comfy-setup-step"><h3>${esc(tr('installStep'))}</h3>${!state.system?`<p class="muted">${esc(tr('guideUnscanned'))}</p>`:`<ol class="comfy-setup-guide-steps">${steps.map(key=>`<li>${esc(tr(key))}</li>`).join('')}</ol>`}<div class="toolbar">${link(guides.portable,'officialPortable')}${link(guides.manual,'officialManual')}${method === 'manual' ? link(guides.manual + '#create-a-virtual-environment','officialPython') + link(guides.manual + '#install-gpu-and-comfyui-dependencies','officialGpu') : ''}</div></section><section class="comfy-setup-step"><h3>${esc(tr('registerStep'))}</h3><p class="muted">${esc(tr('afterInstall'))}</p>${button('installed','selectInstalled','',{primary:true})}</section>`;
  }
  const selectedJob = () => state.managed.jobs.find(job=>job.id===state.managed.jobId);
  const managedForm = () => ({target:state.managedTarget.trim(),name:state.managedName.trim(),port:Number(state.managedPort),profile:state.managedProfile});
  const validManagedPort = () => /^\d+$/.test(state.managedPort) && Number(state.managedPort)>=1024 && Number(state.managedPort)<=65535;
  const canReviewManaged = () => Boolean(state.managed.info?.supported && !state.managed.jobs.some(job=>managedPolling(job)||managedRecoveryBlocked(job)) && state.managedTarget.trim() && state.managedName.trim() && validManagedPort() && state.managed.info.profiles?.some(profile=>profile.id===state.managedProfile));
  const recoveryBlocksResume = id => state.managed.jobs.some(job=>managedRecoveryBlocked(job) && !(job.id===id&&managedVcRecheck(job)));
  const reviewFresh = () => {
    const review=state.managed.review, expires=typeof review?.expiresAt==='number'?review.expiresAt:Date.parse(review?.expiresAt || '');
    return Boolean(review?.reviewId && Number.isFinite(expires) && now()<expires && JSON.stringify(state.managed.reviewForm)===JSON.stringify(managedForm()));
  };
  function managedLabel(id, fallback) {
    const key=`managedStep-${id}`,label=tr(key);return label===`comfySetup.${key}`?fallback || id:label;
  }
  function managedStatus(status) {
    const key=`managedStatus-${status}`,label=tr(key);return label===`comfySetup.${key}`?tr('unknown'):label;
  }
  function managedScope() {
    return `<ul class="comfy-managed-scope"><li><a href="https://github.com/Comfy-Org/ComfyUI" target="_blank" rel="noopener noreferrer">${esc(tr('managedSource'))}</a></li><li>${esc(tr('managedRuntime'))}</li><li>${esc(tr('managedVcScope'))}</li><li>${esc(tr('managedNodes'))}</li><li>${esc(tr('managedAcceleratorScope'))}</li><li>${esc(tr('managedNoModels'))}</li><li>${esc(tr('managedAssetPaths'))}</li></ul>`;
  }
  function requirementsView(info, basis) {
    const target=basis?.target || state.managedTarget || info.defaults?.target || '',profile=basis?.preparationOnly&&basis.profile===null?null:basis?.profile || state.managedProfile;
    const source=basis?.requirements || (info.requirements?.target===target?info.requirements:null);
    const minimum=info.profiles?.find(item=>item.id===profile)?.minimumFreeBytes ?? (source?.profile===profile?source.minimumFreeBytes:null);
    const measured=source?.target===target && source.status==='measured' && Number.isFinite(source.freeBytes);
    return `<section data-csetup-requirements data-csetup-requirements-target="${esc(target)}" aria-label="${esc(tr('managedStorageTitle'))}"><h3>${esc(tr('managedStorageTitle'))}</h3><dl class="comfy-facts">${fact('managedTarget',target)}${fact('managedMinimumFree',bytes(minimum))}${fact('managedMeasuredFree',measured?bytes(source.freeBytes):tr('unknown'))}${measured?fact('managedMeasuredPath',source.checkedPath)+fact('managedMeasuredAt',source.checkedAt):''}</dl><p class="small muted">${esc(tr('managedStorageScope'))}</p>${!measured?`<p role="status">${esc(tr('managedStorageUnknown'))}</p>`:''}</section><p class="comfy-setup-notice" data-csetup-requirements-stale hidden>${esc(tr('managedStorageUnknown'))}</p>`;
  }
  function managedHardwareView(info) {
    const gpus=info.system?.gpus;
    return `<section aria-label="${esc(tr('managedHardwareTitle'))}"><h3>${esc(tr('managedHardwareTitle'))}</h3>${gpus?.length?gpus.map(gpu=>`<dl class="comfy-facts">${fact('gpus',gpu.name)}${fact('driver',gpu.driverVersion || tr('unknown'))}${fact('vram',bytes(gpu.vramBytes))}</dl>`).join(''):`<p class="small muted">${esc(tr('managedHardwareUnknown'))}</p>`}<p class="small muted">${esc(tr('managedHardwareScope'))}</p><div class="toolbar">${link(guides.review,'managedGpuGuide')}${link(guides.manual+'#install-gpu-and-comfyui-dependencies','managedDependencyGuide')}</div></section>`;
  }
  function managedFailureView(job) {
    if(!job.error)return '';
    const actions=['free-disk-space','check-installation-folder','check-folder-permission','check-network-and-resume','check-download-source','resume-verified-download','check-windows-tools','check-local-port','check-installation-record','check-runtime-log','check-dependency-log','check-log-and-resume','check-installation-log','resume-installation',
      'check-vc-runtime-log','check-vc-runtime-installer','repair-newer-vc-runtime','allow-vc-runtime-installation','wait-for-vc-runtime-installer','restart-windows-and-resume','check-vc-runtime-install-log','check-vc-runtime-installation-state','open-vc-runtime-guide'];
    const action=actions.includes(job.failure?.nextAction)?job.failure.nextAction:'check-installation-log';
    return `<section class="comfy-setup-notice" data-csetup-failure aria-label="${esc(tr('managedFailureTitle'))}"><strong>${esc(tr('managedFailureTitle'))}</strong><p>${esc(tr('managedFailure-'+action))}</p>${disclosure('managed-failure-code','details',`<code>${esc(managedFailureCodes.has(job.failure?.code)?job.failure.code:'managed-install-unknown')}</code>`)}</section>`;
  }
  function vcRuntimeView(job) {
    const value=job.vcRuntime;
    const labels={checking:'managedVcChecking',downloading:'managedVcDownloading','verifying-installer':'managedVcVerifying',installing:'managedVcInstalling',ready:value?.installed===true?'managedVcInstalled':'managedVcReady',
      'newer-runtime-unloadable':'managedVcNeedsAttention',canceled:'managedVcNeedsAttention',
      'installation-running':'managedVcPending','installation-state-unknown':'managedVcUnknown','restart-required':'managedVcRestart',failed:'managedVcNeedsAttention','dll-load-failed':'managedVcNeedsAttention'};
    if(!value || !Object.hasOwn(labels,value.status))return '';
    const version=value.after?.installedVersion || value.before?.installedVersion;
    return `<section class="comfy-setup-notice" data-csetup-vc-runtime="${esc(value.status)}" aria-label="${esc(tr('managedVcTitle'))}"><strong>${esc(tr('managedVcTitle'))}</strong><p role="status">${esc(tr(labels[value.status]))}</p>${typeof version==='string'&&/^\d+\.\d+\.\d+\.\d+$/.test(version)?`<p class="small">${esc(tr('version'))}: ${esc(version)}</p>`:''}<p class="small muted">${esc(tr('managedVcScope'))}</p></section>`;
  }
  function builtinJob(job) {
    const builtin=state.managed.info?.builtin;
    return Boolean(builtin && (job?.id===builtin.jobId || job?.environmentId && job.environmentId===builtin.environmentId));
  }
  function acceleratorsFor(job) {
    return job?.accelerators || (builtinJob(job)?state.managed.info?.builtin?.accelerators:null);
  }
  function acceleratorView(job) {
    const value=acceleratorsFor(job);
    if(!value || !['queued','running','ready','unsupported','failed','interrupted','deferred'].includes(value.status))return '';
    const error=value.error?.message || value.error;
    const retry=builtinJob(job) && acceleratorRetryable(value) && job.status==='complete';
    return `<section class="comfy-managed-accelerators" data-csetup-accelerator="${esc(value.status)}" aria-label="${esc(tr('managedAcceleratorTitle'))}">
      <div class="comfy-managed-accelerator-heading"><strong>${esc(tr('managedAcceleratorTitle'))}${value.version?` <span class="small muted">${esc(value.version)}</span>`:''}</strong><span class="status-pill${value.status==='ready'?' success':''}" role="status">${esc(tr(`managedAcceleratorStatus-${value.status}`))}</span></div>
      <p class="small muted">${esc(tr(`managedAcceleratorHelp-${value.status}`))}</p>
      ${error?disclosure('managed-accelerator-error','managedAcceleratorDetails',`<pre>${esc(error)}</pre>`):''}
      ${retry?`<div class="toolbar">${button('managed-accelerator-retry','managedAcceleratorRetry')}</div>`:''}
    </section>`;
  }
  function releaseView(value) {
    if(!value.release)return '';
    const release=value.release,software=value.software || {};
    return `<div class="comfy-setup-notice" role="status"><strong>${esc(tr(release.selection==='latest-stable'?'managedLatestStable':'managedPinnedFallback'))}</strong> · ${esc(software.comfyTag || release.tag || '')}${release.reason?`<p class="small">${esc(release.reason)}</p>`:''}<p class="small muted">${esc(tr(value.compatibility?.status==='ready'?'managedSchemaReady':'managedSchemaPending'))}</p></div>`;
  }
  function managedReviewView() {
    const review=state.managed.review;if(!review)return '';
    const recheck=managedVcRecheck(state.managed.jobs.find(job=>job.id===review.resumeJobId));
    return `<section class="comfy-managed-review" aria-label="${esc(tr('managedReviewTitle'))}"><h3>${esc(tr('managedReviewTitle'))}</h3><dl class="comfy-facts">${fact('managedTarget',review.target)}${fact('root',review.root)}${fact('python',review.python)}${review.outputDirectory?fact('output',review.outputDirectory):''}${fact('version',review.comfyVersion)}${fact('managedProfile',state.managed.info?.profiles?.find(profile=>profile.id===review.profile)?.label || review.profile)}</dl>${releaseView(review)}${review.steps?.length?disclosure('managed-plan','managedPlan',`<ol class="comfy-managed-plan">${review.steps.map(step=>`<li>${esc(managedLabel(step.id,step.label))}</li>`).join('')}</ol>`):''}<p class="comfy-setup-notice" data-csetup-review-warning${reviewFresh()?' hidden':''}>${esc(tr('managedReviewStale'))}</p><p class="small muted">${esc(tr(recheck?'managedVcRecheckHelp':'managedConsent'))}</p><div class="toolbar comfy-managed-actions">${button('managed-start',state.busy==='managed-start'?'managedStarting':recheck?'managedVcRecheck':review.resumeJobId?'managedResumeInstall':'managedInstall','',{primary:true,disabled:!reviewFresh()})}${review.resumeJobId?button('managed-resume','managedReview',review.resumeJobId):''}</div></section>`;
  }
  function managedJobView(job, history = '') {
    const steps=Array.isArray(job.steps)?job.steps:[],complete=steps.filter(step=>step.status==='complete').length;
    const active=managedActive(job),error=job.error?.message || job.error;
    const registrationMissing=builtinJob(job)&&state.managed.info?.builtin?.status==='registration-missing';
    const displayedStatus=registrationMissing?'registration-missing':job.status;
    const profile=state.managed.info?.profiles?.find(item=>item.id===job.profile)?.label || job.profile;
    const version=job.software?.comfyTag || job.comfyVersion || job.release?.tag;
    const help=registrationMissing?'managedRegistrationMissingHelp':job.status==='complete'?'managedCompleteHelp':active?'managedBackground':managedVcRecheck(job)?'managedVcRecheckHelp':managedRetryable(job)?'managedRetryHelp':'';
    const details=`${releaseView(job)}${steps.length?`<ol class="comfy-managed-steps">${steps.map(step=>`<li data-status="${esc(step.status || 'pending')}"><span aria-hidden="true">${step.status==='complete'?'✓':step.status==='running'?'…':step.status==='failed'?'!':'·'}</span><span>${esc(managedLabel(step.id,step.label))}</span><small>${esc(managedStatus(step.status || 'pending'))}</small></li>`).join('')}</ol>`:''}`;
    return `<section class="comfy-managed-job" data-csetup-job="${esc(job.id)}">
      <header class="comfy-managed-job-heading"><div><h2>${esc(job.name || tr('managedTitle'))}</h2>${help?`<p class="muted">${esc(tr(help))}</p>`:''}</div><span class="status-pill${displayedStatus==='complete'?' success':''}">${esc(managedStatus(displayedStatus))}</span></header>
      ${active?`<div class="comfy-managed-progress" role="status" aria-live="polite"><strong>${esc(managedLabel(job.stage,tr('managedInstalling')))}</strong>${steps.length?`<span class="small muted">${esc(tr('managedStepCount',{done:complete,total:steps.length}))}</span>`:''}</div>${steps.length?`<progress max="${steps.length}" value="${complete}" aria-label="${esc(tr('managedProgress'))}"></progress>`:''}`:''}
      <dl class="comfy-facts comfy-managed-summary">${fact('root',job.root || job.target)}${fact('python',job.python)}${job.outputDirectory?fact('output',job.outputDirectory):''}${fact('version',version)}${fact('managedProfile',profile)}${fact('port',job.port && String(job.port))}</dl>
      ${vcRuntimeView(job)}${acceleratorView(job)}
      ${error?`<p class="comfy-error" role="alert">${esc(error)}</p>${managedFailureView(job)}`:''}${job.preparationOnly?`<p class="small muted">${esc(tr('managedPreparationHelp'))}</p>`:''}${state.managed.pollError?`<p class="comfy-setup-notice" role="status">${esc(tr('managedPollFailed'))} ${esc(state.managed.pollError)}</p>`:''}
      <div class="toolbar comfy-managed-actions">${active?button('managed-cancel','managedCancel','',{disabled:['register','start'].includes(job.stage)||job.vcRuntime?.status==='installing'}):job.supersededBy?button('managed-job','managedPreparationSuperseded',job.supersededBy):managedRetryable(job)?job.preparationOnly?button('managed-default','managedPreparationRetry','',{primary:true,disabled:job.failure?.retryable===false}):button('managed-resume',managedVcRecheck(job)?'managedVcRecheck':'managedRetry',job.id,{primary:true,disabled:job.failure?.retryable===false&&!managedVcRecheck(job)}):job.environmentId&&!registrationMissing?button('managed-open','managedOpen',job.id,{primary:true}):''}${button('managed-refresh','managedRefresh')}${!active&&state.managed.info?.supported?button('managed-new','managedNew','',{disabled:acceleratorActive(acceleratorsFor(job))||job.failure?.retryable===false}):''}</div>
      ${['register','start'].includes(job.stage)&&active?`<p class="small muted">${esc(tr('managedFinalizing'))}</p>`:''}
      <div class="comfy-managed-details">${details?disclosure('managed-details','details',details):''}${disclosure('managed-log','managedLogs',`<pre class="comfy-managed-log">${esc(typeof job.output==='string'?job.output:tr('managedNoLogs'))}</pre>`)}${history}</div>
    </section>`;
  }
  function managedView() {
    const managed=state.managed,info=managed.info,job=selectedJob();
    const header=`<header><h2>${esc(tr('managedTitle'))}</h2><p class="muted">${esc(tr('managedIntro'))}</p></header>`,scope=`<section aria-label="${esc(tr('managedScopeTitle'))}"><h3>${esc(tr('managedScopeTitle'))}</h3>${managedScope()}</section>`;
    if(!info)return `${header}${scope}<p role="status">${esc(tr(state.error?'managedLoadRetry':'managedLoading'))}</p>${state.error?`<div class="toolbar comfy-managed-actions">${button('managed-load','managedRefresh')}</div>`:''}`;
    if(!info.supported&&!job)return `${header}<p class="comfy-setup-notice">${esc(info.reason || tr('managedUnavailable'))}</p><div class="toolbar comfy-managed-actions">${button('mode','guide','guide')}${button('mode','existing','existing')}</div>`;
    const builtinAction=info.builtin?.status==='not-prepared'?`<div class="toolbar comfy-managed-actions">${button('managed-default','prepareBuiltin','',{primary:true})}</div>`:'';
    const form=managed.review?.resumeJobId?managedReviewView():job&&!managed.review?'':`<section class="comfy-managed-form" aria-label="${esc(tr('managedReviewTitle'))}"><div class="comfy-setup-path">${field('managedTarget','managedTarget',state.managedTarget,'autocomplete="off" spellcheck="false" placeholder="'+esc(tr('pathPlaceholder'))+'"')}${button('browse','browse','managedTarget')}</div><p class="small muted comfy-managed-target-help">${esc(tr('managedTargetHelp'))}</p><div class="comfy-managed-options">${field('managedName','name',state.managedName,'maxlength="160" autocomplete="off"')}<div class="comfy-setup-words" role="group" aria-label="${esc(tr('managedProfile'))}"><span>${esc(tr('managedProfile'))}</span><div>${(info.profiles || []).map(profile=>`<button type="button" data-csetup-action="profile" data-csetup-profile data-value="${esc(profile.id)}" aria-pressed="${profile.id===state.managedProfile}"${busy()?' disabled':''}>${esc(profile.label)}</button>`).join('')}</div></div>${field('managedPort','port',state.managedPort,'type="number" min="1024" max="65535" step="1"')}</div><p class="small muted">${esc(tr(state.managedProfile==='cpu'?'managedCpuHelp':'managedGpuHelp'))}</p><div class="toolbar comfy-managed-actions">${button('managed-review',state.busy==='managed-review'?'managedReviewing':'managedReview','',{primary:!managed.review,disabled:!canReviewManaged()})}</div>${managedReviewView()}</section>`;
    const history=managed.jobs.length?disclosure('managed-history','managedHistory',`<div class="comfy-managed-history">${managed.jobs.map(item=>`<button type="button" class="comfy-managed-history-item" data-csetup-action="managed-job" data-value="${esc(item.id)}"${busy()?' disabled':''}><span><strong>${esc(item.name || item.target || item.id)}</strong><small>${esc(item.target || item.root || '')}</small></span><small>${esc(managedStatus(item.status))}</small></button>`).join('')}</div>`):'';
    const basis=managed.review || job || {target:state.managedTarget,profile:state.managedProfile};
    const measuredBasis={...basis,requirements:info.requirements?.target===basis.target?info.requirements:basis.requirements};
    return `${header}${builtinAction}${job&&!managed.review?managedJobView(job,history):''}${scope}${requirementsView(info,measuredBasis)}${managedHardwareView(info)}${form}${job&&!managed.review?'':history}`;
  }
  function render() {
    return `<section class="panel comfy-setup" data-comfy-setup aria-busy="${busy()}">${state.mode!=='choice'&&!(state.mode==='managed'&&state.managed.fromLauncher)&&!(state.mode==='existing'&&state.id)?`<div class="comfy-setup-back">${button('mode','back','choice')}</div>`:''}${state.error?`<p class="comfy-error" role="alert">${esc(state.error)}</p>`:''}${state.mode==='choice'?choices():state.mode==='guide'?guideView():state.mode==='managed'?managedView():existingView()}</section>`;
  }
  function updateValidity() {
    const review = boundHost?.querySelector?.('[data-csetup-action="managed-review"]'); if(review)review.disabled=busy() || !canReviewManaged();
    const register = boundHost?.querySelector?.('[data-csetup-action="register"]'); if(register)register.disabled=busy() || !canRegister();
    const warning = boundHost?.querySelector?.('[data-csetup-analysis-warning]'); if(warning)warning.hidden=Boolean(fresh());
    const install=boundHost?.querySelector?.('[data-csetup-action="managed-start"]');if(install)install.disabled=busy() || !reviewFresh();
    const reviewWarning=boundHost?.querySelector?.('[data-csetup-review-warning]');if(reviewWarning)reviewWarning.hidden=reviewFresh();
    const requirement=boundHost?.querySelector?.('[data-csetup-requirements]'),requirementWarning=boundHost?.querySelector?.('[data-csetup-requirements-stale]');
    if(requirement&&requirementWarning&&!selectedJob()&&!state.managed.review){const stale=requirement.dataset.csetupRequirementsTarget!==state.managedTarget.trim();requirement.hidden=stale;requirementWarning.hidden=!stale;}
  }
  function cancelPicker() { pickerSequence++;pickerController?.abort();pickerController=null;picker.cancel(); }
  async function browse(target = 'path') {
    const sequence = ++pickerSequence, token = generation;
    pickerController?.abort();const controller=pickerController=new AbortController();
    state.busy='browse';state.error='';changed();
    try {
      const path=await pickFolder({initialPath:state[target]?.trim() || '',title:tr(target==='diskPath'?'diskPath':target==='managedTarget'?'managedParent':'path'),signal:controller.signal});
      if(token!==generation || sequence!==pickerSequence || controller.signal.aborted)return;
      if(typeof path==='string' && path)state[target]=target==='managedTarget'?`${path.replace(/[\\/]+$/,'')}${path.includes('\\')?'\\':'/'}native`:path;
    } catch(error) {if(token===generation && sequence===pickerSequence && !controller.signal.aborted && error.name!=='AbortError')state.error=error.message || tr('requestFailed');}
    finally {if(token===generation && sequence===pickerSequence){pickerController=null;state.busy='';changed();updateValidity();boundHost?.querySelector?.(`[data-csetup-action="browse"][data-value="${target}"]`)?.focus?.();}}
  }
  async function task(kind, work) {
    if(busy())return;
    const token=generation;state.busy=kind;state.error='';changed();
    try { await work(token); } catch(error) { if(token===generation && error.name!=='AbortError')state.error=error.message || tr('requestFailed'); }
    finally { if(token===generation) { state.busy='';changed(); } }
  }
  async function inspect() {
    if(!state.path.trim()) {state.error=tr('needsPath');changed();return;}
    const path=state.path.trim(), python=state.pythonScope===path?state.python.trim():'';
    await task('inspect',async token=>{
      const info=await api('/setup/inspect',{path,...(python?{python}:{})});
      if(token!==generation)return;
      state.inspection=info;state.inspectedPath=path;state.python=info.python?.path || python;state.pythonScope=path;state.inspectedPython=state.python.trim();
      if(!state.name.trim())state.name=String(info.root || path).replace(/[\\/]+$/,'').split(/[\\/]/).at(-1) || 'ComfyUI';
      if(!state.id && Number.isInteger(info.launch?.port) && info.launch.port>0 && info.launch.port<=65535)state.port=String(info.launch.port);
      if(!info.python?.exists)state.open.add('advanced');
    });
  }
  async function register() {
    if(!fresh())throw new Error(tr('needsAnalysis'));
    if(!state.inspection.python?.exists || !state.python.trim())throw new Error(tr('pythonMissing'));
    if(!state.name.trim())throw new Error(tr('needsName'));
    if(!validPort())throw new Error(tr('portInvalid'));
    await task('register',async token=>{
      const info=state.inspection;
      const saved=await onRegister({...(state.id?{id:state.id}:{}),name:state.name.trim(),root:info.root,python:state.python.trim(),url:`http://127.0.0.1:${Number(state.port)}`,setup:{installationType:info.installationType,version:info.version,paths:info.paths}});
      if(saved===false || token!==generation)return;
    });
  }
  function stopManagedPolling() {
    pollSequence++;clearTimeoutImpl(pollTimer);clearTimeoutImpl(reviewTimer);pollTimer=null;reviewTimer=null;pollPending=false;
  }
  function scheduleReviewExpiry() {
    clearTimeoutImpl(reviewTimer);const review=state.managed.review;
    const expires=typeof review?.expiresAt==='number'?review.expiresAt:Date.parse(review?.expiresAt || '');
    if(Number.isFinite(expires)){reviewTimer=setTimeoutImpl(()=>{reviewTimer=null;updateValidity();},Math.max(0,expires-now()));reviewTimer?.unref?.();}
  }
  async function notifyInstalled(job) {
    if(job?.status!=='complete' || !job.environmentId || notifiedInstalls.has(job.id) || !onInstalled)return;
    const token=generation;notifiedInstalls.add(job.id);
    try { const saved=await onInstalled(job.environmentId);if(saved===false)notifiedInstalls.delete(job.id); }
    catch(error){notifiedInstalls.delete(job.id);if(token===generation&&error.name!=='AbortError'){state.error=error.message || tr('requestFailed');changed();}}
  }
  function acceptJob(value,{notify=false}={}) {
    const job=value?.job || value;
    if(!job?.id)throw new Error(tr('managedInvalidJob'));
    state.managed.jobs=[job,...state.managed.jobs.filter(item=>item.id!==job.id)].slice(0,30);state.managed.jobId=job.id;state.managed.pollError='';
    if(notify)void notifyInstalled(job);
    return job;
  }
  function scheduleManagedPoll(delay=pollIntervalMs) {
    clearTimeoutImpl(pollTimer);pollTimer=null;
    if(state.mode!=='managed' || !boundHost || boundSignal?.aborted || !(managedActive(selectedJob()) || acceleratorActive(acceleratorsFor(selectedJob()))))return;
    pollTimer=setTimeoutImpl(()=>{pollTimer=null;void pollManaged();},delay);pollTimer?.unref?.();
  }
  async function pollManaged() {
    if(pollPending || busy() || state.mode!=='managed' || !boundHost){scheduleManagedPoll();return;}
    const token=generation,sequence=pollSequence,id=state.managed.jobId;pollPending=true;let retryDelay=pollIntervalMs;
    try {
      const result=await api(`/setup/managed/jobs/${encodeURIComponent(id)}`);
      if(token!==generation || sequence!==pollSequence || state.mode!=='managed' || id!==state.managed.jobId)return;
      const previous=selectedJob(),job=acceptJob(result);changed();if(managedActive(previous)&&job.status==='complete')await notifyInstalled(job);
    } catch(error) {
      if(token===generation && sequence===pollSequence && error.name!=='AbortError'){state.managed.pollError=error.message || tr('requestFailed');retryDelay=Math.max(5000,pollIntervalMs);changed();}
    } finally {if(token===generation && sequence===pollSequence){pollPending=false;scheduleManagedPoll(retryDelay);}}
  }
  async function loadManaged() {
    if(busy())return state.busy==='managed-load'?managedLoadTask:undefined;
    stopManagedPolling();
    const request=task('managed-load',async token=>{
      const info=await api('/setup/managed');if(token!==generation)return;
      const previous=selectedJob();state.managed.info=info;state.managed.jobs=Array.isArray(info.jobs)?info.jobs.slice(0,30):[];
      if(!state.managedTarget){const defaults=info.defaults || {};state.managedTarget=defaults.target || '';state.managedName=defaults.name || 'AWIW ComfyUI';state.managedPort=String(defaults.port || 8189);state.managedProfile=defaults.profile || info.profiles?.[0]?.id || '';}
      const job=state.managed.jobs.find(item=>item.id===state.managed.jobId) || state.managed.jobs.find(item=>state.managed.environmentId&&item.environmentId===state.managed.environmentId) || (state.managed.fromLauncher&&state.managed.jobs.find(item=>item.id===info.builtin?.jobId)) || state.managed.jobs.find(managedPolling) || state.managed.jobs.find(item=>!item.supersededBy);state.managed.jobId=job?.id || '';
      if(managedActive(previous)&&job?.id===previous.id&&job.status==='complete')await notifyInstalled(job);
    });managedLoadTask=request;
    try{await request;}finally{if(managedLoadTask===request)managedLoadTask=null;}
    scheduleManagedPoll();scheduleReviewExpiry();
  }
  async function reviewManaged(resumeJobId) {
    if(!state.managed.info?.supported)throw new Error(tr('managedUnavailable'));
    if(recoveryBlocksResume(resumeJobId))throw new Error(tr('managedFailure-check-vc-runtime-installation-state'));
    if(state.managed.jobs.some(managedPolling))throw new Error(tr('managedAlreadyRunning'));
    if(!resumeJobId){if(!state.managedTarget.trim())throw new Error(tr('managedNeedsTarget'));if(!state.managedName.trim())throw new Error(tr('needsName'));if(!validManagedPort())throw new Error(tr('managedPortInvalid'));if(!state.managed.info.profiles?.some(profile=>profile.id===state.managedProfile))throw new Error(tr('managedNeedsProfile'));}
    else {const job=state.managed.jobs.find(item=>item.id===resumeJobId);if(!managedRetryable(job))throw new Error(tr('managedRetryUnavailable'));state.managedTarget=job.target || '';state.managedName=job.name || 'AWIW ComfyUI';state.managedProfile=job.profile || '';state.managedPort=String(job.port || 8189);}
    const form=managedForm();
    await task('managed-review',async token=>{
      const review=await api('/setup/managed/review',resumeJobId?{resumeJobId}:form);if(token!==generation)return;
      state.managed.review=review;state.managed.reviewForm=form;scheduleReviewExpiry();
    });
  }
  async function startManaged() {
    if(!reviewFresh())throw new Error(tr('managedReviewStale'));
    if(recoveryBlocksResume(state.managed.review.resumeJobId))throw new Error(tr('managedFailure-check-vc-runtime-installation-state'));
    if(state.managed.jobs.some(managedPolling))throw new Error(tr('managedAlreadyRunning'));
    const reviewId=state.managed.review.reviewId;
    await task('managed-start',async token=>{
      const result=await api('/setup/managed/start',{reviewId});if(token!==generation)return;
      const job=acceptJob(result);state.managed.review=null;state.managed.reviewForm=null;clearTimeoutImpl(reviewTimer);changed();if(job.status==='complete')await notifyInstalled(job);
    });scheduleManagedPoll();
  }
  async function cancelManaged() {
    const job=selectedJob();if(!managedActive(job)||['register','start'].includes(job.stage)||job.vcRuntime?.status==='installing')return;
    stopManagedPolling();
    await task('managed-cancel',async token=>{const result=await api(`/setup/managed/jobs/${encodeURIComponent(job.id)}/cancel`,{});if(token===generation&&(result?.id || result?.job?.id))acceptJob(result);});scheduleManagedPoll();
  }
  async function action(name,value) {
    if(busy())return;
    state.error='';
    try {
      if(name==='profile') { if(state.managed.info?.profiles?.some(profile=>profile.id===value)){state.managedProfile=value;changed();} }
      else if(name==='mode') { if(!['choice','existing','guide','managed'].includes(value))return;cancelPicker();stopManagedPolling();state.mode=value;changed();if(value==='managed')await loadManaged(); }
      else if(name==='inspect')await inspect();
      else if(name==='register')await register();
      else if(name==='system')await task('system',async token=>{const system=await api('/setup/system',state.diskPath.trim()?{path:state.diskPath.trim()}:{});if(token===generation)state.system=system;});
      else if(name==='browse')await browse(['diskPath','managedTarget'].includes(value)?value:'path');
      else if(name==='installed') {state.mode='existing';changed();await browse('path');}
      else if(name==='managed-load'||name==='managed-refresh')await loadManaged();
      else if(name==='managed-review')await reviewManaged();
      else if(name==='managed-start')await startManaged();
      else if(name==='managed-default') {
        await task('managed-start',async token=>{const result=await api('/setup/managed/prepare-default',{});if(token!==generation)return;const job=acceptJob(result);state.managed.review=null;state.managed.reviewForm=null;changed();if(job.status==='complete')await notifyInstalled(job);});scheduleManagedPoll();
      }
      else if(name==='managed-accelerator-retry') {
        const current=selectedJob();if(!builtinJob(current) || current.status!=='complete' || !acceleratorRetryable(acceleratorsFor(current)))return;
        stopManagedPolling();
        await task('managed-accelerator-retry',async token=>{const result=await api('/setup/managed/prepare-default',{retryAccelerators:true});if(token!==generation)return;acceptJob(result);});scheduleManagedPoll();
      }
      else if(name==='managed-cancel')await cancelManaged();
      else if(name==='managed-resume')await reviewManaged(value);
      else if(name==='managed-open')await notifyInstalled(state.managed.jobs.find(job=>job.id===value));
      else if(name==='managed-new'){if(state.managed.jobs.some(managedRecoveryBlocked))throw new Error(tr('managedFailure-check-vc-runtime-installation-state'));if(state.managed.jobs.some(managedPolling))throw new Error(tr('managedAlreadyRunning'));stopManagedPolling();state.managed.jobId='';state.managed.review=null;state.managed.reviewForm=null;state.managedTarget='';state.managedName='AWIW ComfyUI';changed();}
      else if(name==='managed-job'){if(!state.managed.jobs.some(job=>job.id===value))return;stopManagedPolling();state.managed.review=null;await task('managed-job',async token=>{const result=await api(`/setup/managed/jobs/${encodeURIComponent(value)}`);if(token===generation)acceptJob(result);});scheduleManagedPoll();}
    } catch(error) {state.error=error.message || tr('requestFailed');changed();}
  }
  function reset() { generation++;cancelPicker();stopManagedPolling();state=initial(); }
  function setEditing(environment) {
    reset();state.mode='existing';state.id=environment.id || '';state.editingOwnership=environment.ownership==='internal'?'internal':'external';state.path=environment.root || '';state.name=environment.name || '';state.python=environment.python || '';state.pythonScope=state.path.trim();
    try { const url=new URL(environment.url);state.port=url.port || (url.protocol==='https:'?'443':'80'); } catch {}
  }
  function showManaged({environmentId='',returnToEnvironment=Boolean(environmentId)}={}) { reset();state.mode='managed';state.managed.fromLauncher=returnToEnvironment;state.managed.environmentId=environmentId;return loadManaged(); }
  function bind(host,signal) {
    boundHost=host;boundSignal=signal;
    const options=signal?{signal}:{};
    host.addEventListener('click',event=>{const control=event.target.closest?.('[data-csetup-action]');if(control && !control.disabled)void action(control.dataset.csetupAction,control.dataset.value || '');},options);
    host.addEventListener('input',event=>{if(busy())return;const {csetupField:field}=event.target.dataset || {};if(['path','name','python','port','diskPath','managedTarget','managedName','managedPort','managedProfile'].includes(field)){state[field]=event.target.value;if(field==='python')state.pythonScope=state.path.trim();updateValidity();}},options);
    host.addEventListener('change',event=>{if(!busy()&&event.target.dataset?.csetupField==='managedProfile'){state.managedProfile=event.target.value;changed();}},options);
    host.addEventListener('keydown',event=>{if(event.key!=='Enter' || busy())return;const field=event.target.dataset?.csetupField;if(field==='path'){event.preventDefault();void action('inspect','');}},options);
    host.addEventListener('toggle',event=>{const key=event.target.dataset?.csetupOpen;if(key){event.target.open?state.open.add(key):state.open.delete(key);}},{...options,capture:true});
    signal?.addEventListener('abort',()=>{generation++;cancelPicker();stopManagedPolling();state.busy='';boundHost=null;boundSignal=null;},{once:true});
    if(state.mode==='managed')void loadManaged();
  }
  return {render,bind,reset,setEditing,showManaged};
}
