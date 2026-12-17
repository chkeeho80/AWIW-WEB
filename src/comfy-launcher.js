import { t, getLocale } from './i18n.js';
import './locales/comfy-launcher.js';
import { createFolderPicker } from './folder-picker.js';
import { formatComfyLogEntries } from './comfy-launcher-log-format.js';
import {launcherIsRemote,launcherConfigurationChanges,launcherMetrics,launcherLogGroups} from './comfy-launcher-presentation.js';
import { logicalRect } from './ui-geometry.js';
import { escapeHtml as defaultEscapeHtml } from './html-escape.js';
import { engineStateOfEnvironment, reportRuntime } from './comfy-engine.js';
export { cleanComfyOutput, classifyComfyOutput, formatComfyLogLines, formatComfyLogEntries } from './comfy-launcher-log-format.js';
const tr = (key, values) => t('comfyLauncher.' + key, values);
const defaults = () => ({ memory:'automatic',manager:'disabled',attention:'automatic',previewMethod:'default',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:'' });
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const quote = args => args.map(value => /\s|"/.test(value) ? JSON.stringify(value) : value).join(' ');
const FIELDS = ['memory','attention','previewMethod','manager'];
const STREAMS = ['all','stdout','stderr','system'];
export function createComfyLauncher({ api, esc: escapeHtml, icon = () => '', toast = () => {}, onChange = () => {}, getEnvironment = () => null, renderEnvironment = () => '', confirm: confirmOverride, clipboard = value => navigator.clipboard.writeText(value), chooseFolder, folderPicker } = {}) {
  const esc = escapeHtml || defaultEscapeHtml;
  const state = { loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,yamlOpen:false,overrideOpen:false,presetName:'',preview:null,scriptPath:'',modelRoot:'',notice:'',logRunId:'',stream:'all',level:'all',filter:'',picking:false,settingsPanel:'',sheet:'',question:null,justOn:false,allOpen:false,openGroups:new Set() };
  // The stream keeps one element per line, so a line can sink into its tick instead of being redrawn.
  const view = { lines:new Map(),rows:new Map(),known:new Set(),fresh:new Map(),runId:null,primed:false,pending:0,budget:0,lift:0,timer:0,lastState:'',justTimer:0,lastPoll:0 };
  let host, controller, timer, clock, epoch=0, refreshTask=null, runtimeMutation=null, logRevision=0, envId='', layoutObserver, capabilityRefreshRequested=false;
  const painted = new WeakMap();
  const picker=folderPicker||createFolderPicker({esc,icon});

  const pickFolder=chooseFolder||((options)=>picker.choose(options));
  const route = action => `/environments/${encodeURIComponent(envId)}/${action}`;
  const selected = () => state.options?.presets?.find(item=>item.id===state.options.selectedPresetId);
  const dirty = () => !equal(state.draft,{...defaults(),...selected()?.config});
  const runtime = () => state.snapshot?.runtime || {state:'stopped',owned:false};
  const off = extra => extra||state.busy?'disabled':'';
  const button = (label, action, {primary=false,disabled=false,value=''}={}) => `<button type="button" class="${primary?'cl-go':'cl-t'}" data-cl-action="${action}" data-value="${esc(value)}" ${off(disabled)}>${esc(label)}</button>`;
  const quiet = (label, action, {disabled=false,value=''}={}) => `<button type="button" class="cl-t cl-q" data-cl-action="${action}" data-value="${esc(value)}" ${off(disabled)}>${esc(label)}</button>`;
  const textField = (label,key,value,placeholder='') => `<label class="cl-field"><span>${esc(label)}</span><input data-cl-field="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false"></label>`;
  const locale = () => getLocale()==='ko'?'ko-KR':'en-US';
  const clockText = value => new Date(value).toLocaleTimeString(locale(),{hour:'numeric',minute:'2-digit'});
  const dayText = value => {const day=new Date(value),now=new Date();return day.toDateString()===now.toDateString()?tr('today'):day.toLocaleDateString(locale(),{month:'short',day:'numeric'});};
  const between = (from,to) => Math.max(0,(new Date(to).getTime()-new Date(from).getTime())/1000);
  const duration = seconds => {const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60);return h?tr('durH',{h,m}):m?tr('durM',{m}):tr('durS',{s:Math.round(seconds)});};
  const mode = () => !getEnvironment()?.id?'none':launcherIsRemote(getEnvironment())?'remote':'local';
  // On, starting and failed are the app's one engine state (comfy-engine), so this page and every other mark agree.
  // The process's own state adds only what the engine cannot know: stopping, and a run that is up but not answering yet.
  const engine = () => engineStateOfEnvironment(getEnvironment());
  const power = () => {
    if(!state.loaded)return 'loading';
    const value=runtime().state||'stopped',shared=engine();
    if(value==='stopping')return 'stopping';
    if(shared==='ready')return runtime().owned?'on':'off';
    if(shared==='starting'||['starting','starting-slow','running'].includes(value))return 'starting';
    return shared==='failed'?'failed':'off';
  };
  const elapsed = () => runtime().startedAt?between(runtime().startedAt,Date.now()):0;
  const usualStart = () => {const times=(state.snapshot?.history||[]).filter(run=>run.readyAt&&run.startedAt).slice(0,9).map(run=>between(run.startedAt,run.readyAt)).sort((a,b)=>a-b);return times.length?Math.max(3,times[Math.floor(times.length/2)]):12;};
  const changedKeys = () => {
    if(!state.loaded)return [];
    if(runtime().owned&&runtime().config)return launcherConfigurationChanges(state.draft,runtime());
    const base={...defaults(),...selected()?.config};
    return Object.keys(defaults()).filter(key=>!equal(state.draft[key]??defaults()[key],base[key]));
  };

  /* ---------- top line and state ---------- */
  function topView(){
    const env=getEnvironment()||{};
    return `<button type="button" class="cl-word cl-env" data-cl-action="sheet" data-value="env" data-cl-anchor="env" aria-expanded="${state.sheet==='env'}" title="${esc(env.root||env.url||'')}">${esc(env.name||tr('title'))}</button><span class="cl-top-side">${mode()==='local'?`<button type="button" class="cl-word" data-cl-action="refresh" ${off()}>${esc(tr('recheck'))}</button>`:`<button type="button" class="cl-word" data-comfy="check">${esc(tr('recheck'))}</button>`}<button type="button" class="cl-word cl-open" data-comfy="workspace">${esc(tr('workspace'))} ↗</button></span>`;
  }
  function statusView(){
    const r=runtime(),p=power(),env=getEnvironment()||{},status=state.loaded?r.state||'stopped':'loading';
    const elsewhere=p==='off'&&!r.owned&&engine()==='ready';
    const head=p==='starting'?`${esc(tr('headStarting'))}<span class="cl-sec" data-cl-sec>${esc(tr('seconds',{seconds:elapsed().toFixed(1)}))}</span>`
      :esc(tr(p==='loading'?'status_loading':p==='on'?(state.justOn?'headJustOn':'headOn'):p==='stopping'?'headStopping':p==='failed'?'headFailed':elsewhere?'headElsewhere':r.state==='interrupted'?'headInterrupted':'headOff'));
    const last=(state.snapshot?.history||[]).find(run=>run.startedAt);
    let since='';
    if(p==='on'&&r.startedAt)since=tr('sinceOn',{time:clockText(r.startedAt),duration:duration(between(r.startedAt,Date.now()))})+(r.readyAt?' · '+tr('tookReady',{seconds:between(r.startedAt,r.readyAt).toFixed(1)}):'');
    else if(p==='failed')since=[r.exitCode!=null?tr('exitLine',{code:r.exitCode}):'',last?tr('sinceOff',{time:dayText(last.startedAt)+' '+clockText(last.startedAt)}):''].filter(Boolean).join(' · ');
    else if(p==='off')since=elsewhere?tr('unowned'):last?tr('sinceOff',{time:dayText(last.startedAt)+' '+clockText(last.startedAt)}):tr('neverStarted');
    else if(p==='loading')since=tr('loading');
    const facts=launcherMetrics(env,r),line=p==='on'?[facts.comfyVersion?'ComfyUI '+facts.comfyVersion:'',facts.pythonVersion?'Python '+facts.pythonVersion.split(/\s+/)[0]:'',facts.torchVersion?'PyTorch '+facts.torchVersion:'',facts.pid?'PID '+facts.pid:'',facts.port].filter(Boolean).join(' · '):'';
    return `<h1 class="cl-head" data-state="${esc(r.state||'stopped')}" data-head="${p}${state.justOn?'-new':''}${elsewhere?'-elsewhere':''}" title="${esc(tr(status))}" role="status">${head}</h1><p class="cl-since">${esc(since)}</p><p class="cl-facts" title="${esc(env.root||env.url||'')}">${esc(line)}</p>${r.state==='starting-slow'?`<p class="cl-notice">${esc(tr('slowHelp'))}</p>`:''}${r.error?`<p class="cl-error" role="status">${esc(r.error)}</p>`:''}${r.logError?`<p class="cl-error">${esc(tr('logError'))}: ${esc(r.logError)}</p>`:''}`;
  }

  /* ---------- the settings as one sentence ---------- */
  function optionEntries(field) {
    const fallback={memory:['automatic','normal_vram','high_vram','conserve_vram','no_vram','cpu','gpu_only','dynamic_off'],manager:['disabled','enabled','background','legacy'],attention:['automatic','sage','flash','pytorch','split','quad','ck'],previewMethod:['default','none','auto','latent2rgb','taesd']};
    return state.options?.capabilities?.[field] || fallback[field].map(id=>({id,available:id==='automatic'||id==='disabled'||id==='default'}));
  }
  const managedSage = (field,id) => field==='attention'&&id==='sage'&&state.options?.capabilities?.dependencyCheck==='sage-managed-receipt';
  const optionLabel = (field,id) => tr(managedSage(field,id)?'sage2':field==='previewMethod'?'preview_'+id:id);
  function optionRows(field) {
    return optionEntries(field).map(item=>{
      const unavailable=managedSage(field,item.id)&&item.flagSupported===true&&item.dependencyReady===false?'sageSetupRequired':'unsupported';
      return `<button type="button" class="${state.draft[field]===item.id?'sel':''}" data-cl-action="pick" data-field="${field}" data-value="${esc(item.id)}" ${item.available?'':'disabled'}><span>${esc(optionLabel(field,item.id))}${item.available?'':`<small>${esc(tr(unavailable))}</small>`}</span></button>`;
    }).join('');
  }
  function optionHelp(field) {
    const advanced=String(state.draft.advancedArguments||''),lines=[];
    if(field==='memory'){
      const dynamicDisabled=state.draft.memory==='conserve_vram'||state.draft.memory==='dynamic_off'||/(?:^|\s)--disable-dynamic-vram(?:\s|=|$)/.test(advanced);
      const key=state.draft.memory==='cpu'?'memoryCpuHelp':dynamicDisabled?'memoryConserveHelp':state.draft.memory==='automatic'||state.draft.memory==='normal_vram'?'memoryVideoHelp':state.draft.memory==='high_vram'||state.draft.memory==='gpu_only'?'memoryResidentHelp':'';
      if(key)lines.push(`<p>${esc(tr(key))}</p>`);
    }
    if(field==='previewMethod')lines.push(`<p>${esc(tr(/(?:^|\s)--preview-method(?:\s|=|$)/.test(advanced)?'previewAdvancedHelp':state.draft.previewMethod==='taesd'?'previewTinyHelp':state.draft.previewMethod==='default'?'previewDefaultHelp':'previewHelp'))}</p>`);
    const capabilities=state.options?.capabilities;
    if(field==='attention'){
      const sageMode=capabilities?.attention?.find(item=>item.id==='sage'),sage=capabilities?.accelerators?.sage;
      if(capabilities?.dependencyCheck==='sage-managed-receipt'&&sageMode?.flagSupported===true){
        const ready=sageMode.dependencyReady===true&&sage?.status==='ready';
        const key=ready?'sageReadyHelp':['queued','running'].includes(sage?.status)?'sagePreparingHelp':sage?.status==='failed'?'sageFailedHelp':sage?.status==='unsupported'?'sageUnsupportedHelp':'sageSetupHelp';
        lines.push(`<p data-cl-sage-status>${esc(tr(key,{version:sage?.version||'2'}))}</p>`);
      }
    }
    if(field==='attention'||field==='manager'||capabilities?.known===false)lines.push(`<p>${esc(tr(capabilities?.known===false?'unknownCatalog':capabilities?.dependencyCheck==='sage-managed-receipt'?'managedCapabilityHelp':'capabilityHelp'))}</p>`);
    return lines.join('');
  }
  const pathKey = value => {
    const path=String(value||'').trim().replaceAll('\\','/').replace(/\/+$/,'');
    return /^(?:[a-z]:|\/\/)/i.test(path)?path.toLowerCase():path;
  };
  const modelPathInfo = () => state.options?.modelPaths || {};
  const automaticConfigs = () => modelPathInfo().automaticConfigs || [];
  const configuredPaths = () => state.draft.extraModelPathsConfigs.map(path => (modelPathInfo().configs||[]).find(item=>pathKey(item.path)===pathKey(path))||{path,folders:[],categories:[]});
  const folderNames = entry => entry.folders?.length?entry.folders:entry.folder?[entry.folder]:[];
  function folderEntries() {
    const base=modelPathInfo().defaultModelsDirectory||(getEnvironment()?.root?getEnvironment().root.replace(/[\\/]+$/,'')+'/models':'');
    return [{path:base,automatic:true},...automaticConfigs().flatMap(row=>folderNames(row).map(path=>({path,automatic:true}))),...configuredPaths().flatMap(row=>(folderNames(row).length?folderNames(row):[row.path]).map(path=>({path,automatic:false})))].filter(row=>row.path);
  }
  function sayView() {
    if(!state.loaded)return '';
    const changes=changedKeys(),preset=selected();
    const word=(key,label,changed,action='sheet')=>`<button type="button" class="cl-w${changed?' ch':''}" data-cl-action="${action}" data-value="${key}" data-cl-anchor="${key}" aria-expanded="${state.sheet===key||state.settingsPanel===key||(key==='preset'&&state.settingsPanel==='presets')}" ${off()}>${label}</button>`;
    const words={
      preset:word('preset',esc(preset?.builtin||!preset?tr('defaults'):preset.name),false),
      folders:word('paths',esc(tr('foldersWord',{count:folderEntries().length})),changes.includes('extraModelPathsConfigs')||changes.includes('modelsDirectory'),'settings'),
      advanced:word('advanced',`<code>${esc(state.draft.advancedArguments||tr('noArgs'))}</code>`,['advancedArguments','disableSmartMemory','outputDirectory'].some(key=>changes.includes(key)),'settings'),
      auto:word('auto',esc(tr(state.options.startWithApp?'autoOn':'autoOff')),false,'auto')
    };
    for(const field of FIELDS)words[field]=word(field,esc(optionLabel(field,state.draft[field])),changes.includes(field));
    return tr('say').replace(/\{(\w+)\}([,.!?…]?)/g,(match,name,mark)=>words[name]?(mark?`<span class="cl-nb">${words[name]}${mark}</span>`:words[name]):match);
  }
  function actsView() {
    const r=runtime(),p=power(),changes=changedKeys(),unsaved=state.loaded&&dirty();
    const saveAs=quiet(tr('saveAs'),'settings',{value:'presets',disabled:!state.loaded});
    let html='';
    if(r.owned&&p==='on')html=changes.length?button(tr('applyRestart'),'restart',{primary:true})+quiet(tr('resetDraft'),'reset-draft')+saveAs:button(tr('restart'),'restart')+quiet(tr('stop'),'stop')+(unsaved?saveAs:'');
    else if(r.owned&&p==='starting')html=quiet(tr('stop'),'stop');
    else if(r.owned&&p==='stopping')html='';
    else html=button(tr(unsaved?'startOnce':'start'),'start',{primary:true,disabled:!state.loaded})+(unsaved?quiet(tr('resetDraft'),'reset-draft')+saveAs:'');
    const note=r.owned&&changes.length?tr('changeNote',{count:changes.length}):unsaved?tr('unsaved'):'';
    return `${html}<span class="cl-note" data-cl-dirty ${r.owned&&changes.length?'data-changed':''}>${esc(note)}</span>`;
  }

  /* ---------- the small sheet under a word ---------- */
  function askView(){return state.question?`<div class="cl-ask" role="alertdialog"><p>${esc(state.question.message)}</p><div>${`<button type="button" class="cl-go" data-cl-action="answer" data-value="yes">${esc(state.question.yes)}</button><button type="button" class="cl-t cl-q" data-cl-action="answer" data-value="no">${esc(tr('keep'))}</button>`}</div></div>`:'';}
  function sheetView() {
    const key=state.sheet;
    if(key==='env')return `<div class="cl-sheet-env" data-cl-environment>${renderEnvironment()}</div>`;
    if(!key||!state.loaded)return '';
    if(key==='preset')return `${state.options.presets.map(item=>`<button type="button" class="${item.id===state.options.selectedPresetId?'sel':''}" data-cl-action="preset" data-value="${esc(item.id)}"><span>${esc(item.builtin?tr('defaults'):item.name)}${item.id===state.options.defaultPresetId?`<small>${esc(tr('default'))}</small>`:''}</span></button>`).join('')}<hr><button type="button" class="act" data-cl-action="settings" data-value="presets">${esc(tr('presetActions'))}</button><p>${esc(tr('presetSheetHelp'))}</p>`;
    if(key==='stream')return STREAMS.map(value=>`<button type="button" class="${state.stream===value?'sel':''}" data-cl-action="stream" data-value="${value}"><span>${esc(tr(value==='all'?'allStreams':value))}</span></button>`).join('');
    if(!FIELDS.includes(key))return '';
    const help=optionHelp(key);
    return `${optionRows(key)}${help?`<hr><div data-cl-option-help>${help}</div>`:''}`;
  }
  function placeSheet() {
    const sheet=host?.querySelector('[data-cl-sheet]'),root=host?.querySelector('.cl-ignite');
    if(!sheet?.style||!root||!state.sheet)return;
    const anchor=host.querySelector(`[data-cl-anchor="${state.sheet}"]`);
    if(!anchor?.getBoundingClientRect)return;
    const window=host.ownerDocument?.defaultView,a=logicalRect(anchor,window),r=logicalRect(root,window),width=sheet.offsetWidth||300,height=sheet.offsetHeight||200;
    const below=a.bottom-r.top+8,above=a.top-r.top-height-8,top=below+height>r.height-12&&above>12?above:below;
    sheet.style.left=Math.max(12,Math.min(a.left-r.left-8,r.width-width-12))+'px';
    sheet.style.top=Math.max(12,top)+'px';
    sheet.style.maxHeight=Math.max(160,r.height-Math.max(12,top)-12)+'px';
  }
  function paintSheet() {
    const sheet=put('[data-cl-sheet]',sheetView());
    sheet?.classList?.toggle('on',Boolean(state.sheet&&(state.loaded||state.sheet==='env')));
    if(sheet?.dataset)sheet.dataset.key=state.sheet;
    for(const anchor of host?.querySelectorAll?.('[data-cl-anchor]')||[])anchor.setAttribute('aria-expanded',String(anchor.dataset.clAnchor===state.sheet));
    placeSheet();
  }
  function openSheet(key){state.sheet=state.sheet===key?'':key;paintSheet();}
  function closeSheet(){if(!state.sheet)return;state.sheet='';paintSheet();}
  function ask(message,yes) {
    if(confirmOverride)return Promise.resolve(confirmOverride(message));
    state.question?.resolve(false);
    return new Promise(resolve=>{state.question={message,yes,resolve};paintAsk();});
  }
  function paintAsk(){const html=askView();for(const slot of host?.querySelectorAll?.('[data-cl-ask]')||[])slot.innerHTML=slot.closest?.('dialog')||!state.settingsPanel?html:'';host?.querySelector('[data-cl-ask] .cl-go')?.focus?.();}
  function answer(value){const question=state.question;state.question=null;paintAsk();question?.resolve(value);}

  /* ---------- the full sheets: folders, advanced, presets ---------- */
  function shelves(folders){const groups=new Map();for(const folder of folders){const clean=String(folder).replace(/[\\/]+$/,''),cut=Math.max(clean.lastIndexOf('\\'),clean.lastIndexOf('/')),root=cut>2?clean.slice(0,cut):'',kind=cut>2?clean.slice(cut+1):clean;if(!groups.has(root))groups.set(root,[]);groups.get(root).push([kind,folder]);}return [...groups].map(([root,kinds])=>`<div class="cl-shelf">${root?`<span class="cl-shelf-root">${esc(root)}</span>`:''}<span class="cl-shelf-kinds">${kinds.map(([kind,folder])=>`<code class="cl-model-folder" title="${esc(folder)}">${esc(kind)}</code>`).join('')}</span></div>`).join('');}
  function modelPathRow(entry, automatic=false) {
    const folders=folderNames(entry),categories=entry.categories||[];
    return `<li class="cl-model-link"><div class="cl-model-link-main">${shelves(folders.length?folders:[entry.path])}<small>${esc(tr(automatic?'automaticModelConfig':entry.managed?'managedModelConfig':'externalModelConfig'))}${categories.length?' · '+esc(tr('modelCategoryCount',{count:categories.length})):''}${entry.exists===false?` · <b class="cl-path-error">${esc(tr('missingModelConfig'))}</b>`:entry.readable===false?' · '+esc(tr('unreadModelConfig')):''}</small>${categories.length?`<small class="cl-model-categories" title="${esc(categories.join(' · '))}">${esc(categories.join(' · '))}</small>`:''}</div>${automatic?'':`<button type="button" class="cl-t cl-q cl-unlink" data-cl-action="remove-model-folder" data-value="${esc(entry.path)}" aria-label="${esc(tr('unlinkModelFolder'))}: ${esc(folders.join(', ')||entry.path)}" ${off()}>${esc(tr('unlinkModelFolder'))}</button>`}</li>`;
  }
  function pathsView() {
    const defaultPath=modelPathInfo().defaultModelsDirectory||(getEnvironment()?.root?getEnvironment().root.replace(/[\\/]+$/,'')+'/models':'');
    const automatic=automaticConfigs(),added=configuredPaths();
    return `<section class="cl-model-path-section"><h3>${esc(tr('defaultModelsDirectory'))}</h3><code class="cl-default-model-path">${esc(defaultPath||tr('installationDefault'))}</code>
        <details class="cl-path-advanced" data-cl-details="override" ${state.overrideOpen||state.draft.modelsDirectory?'open':''}><summary>${esc(tr('overrideModelsDirectory'))}</summary><p>${esc(tr('modelsOverrideHelp'))}</p><div class="cl-path-row">${textField(tr('modelsDirectory'),'modelsDirectory',state.draft.modelsDirectory,defaultPath)}${button(tr('browse'),'browse',{value:'modelsDirectory'})}</div>
          <div data-cl-override-actions ${state.draft.modelsDirectory?'':'hidden'}><p class="cl-path-warning">${esc(tr('modelsOverrideActive'))}</p><div class="cl-actions">${button(tr('useDefaultModels'),'clear-model-override')}${button(tr('convertToAdditional'),'convert-model-override')}</div></div>
        </details>
      </section>
      <section class="cl-model-path-section"><h3>${esc(tr('additionalModels'))}</h3><p>${esc(tr('additionalModelsHelp'))}</p>
        ${automatic.length||added.length?`<ul class="cl-model-links">${automatic.map(entry=>modelPathRow(entry,true)).join('')}${added.map(entry=>modelPathRow(entry)).join('')}</ul>`:`<p class="cl-path-empty">${esc(tr('noAdditionalModels'))}</p>`}${automatic.length?`<p>${esc(tr('automaticModelConfigHelp'))}</p>`:''}
        <div class="cl-actions">${button(tr('addModelFolder'),'add-model-folder',{primary:true,disabled:state.picking})}</div><p>${esc(tr('modelPathsPending'))}</p>
        <details class="cl-path-advanced" data-cl-details="yaml" ${state.yamlOpen?'open':''}><summary>${esc(tr('advancedModelYaml'))}</summary><label class="cl-field"><span>${esc(tr('extraModelPathsConfigs'))}</span><textarea rows="3" data-cl-field="extraModelPathsConfigs" spellcheck="false">${esc(state.draft.extraModelPathsConfigs.join('\n'))}</textarea><small>${esc(tr('yamlHelp'))}</small></label></details>
      </section>`;
  }
  // The server sends launch notes as fixed English sentences (the AI tools read them as they are); the screen shows them in the chosen language.
  function warningText(warning){
    const text=String(warning||'');
    if(text.startsWith('The option catalog is unavailable.'))return tr('warnNoCatalog');
    if(text.startsWith('The installed command-line option is supported;'))return tr('warnOptionalPackages');
    if(text.startsWith('Only literal launch arguments were imported.'))return tr('warnImportedLiteral');
    const kept=/^The registered local address is retained; script (--[a-z-]+) was not imported\.$/.exec(text);
    if(kept)return tr('warnAddressKept',{flag:kept[1]});
    return text;
  }
  function previewView() {
    if(!state.preview)return '';
    return `<section class="cl-review" aria-label="${esc(tr('review'))}"><h3>${esc(tr('review'))}</h3><pre>${esc(quote(state.preview.command))}</pre>${(state.preview.warnings||[]).map(warning=>`<p>${esc(warningText(warning))}</p>`).join('')}<div class="cl-actions">${button(tr('close'),'cancel-preview')}</div></section>`;
  }
  function settingsView(){
    if(!state.settingsPanel||!state.loaded)return '';
    const panel=state.settingsPanel,preset=selected(),opts=state.options,title={paths:'manageFolders',advanced:'advancedShort',presets:'presetActions'}[panel];
    const content=panel==='paths'?`<div class="cl-path-settings">${pathsView()}</div>`
      :panel==='presets'?`<div class="cl-preset-save"><div class="cl-preset-list">${opts.presets.map(item=>`<button type="button" class="cl-preset${item.id===opts.selectedPresetId?' sel':''}" data-cl-action="preset" data-value="${esc(item.id)}" aria-pressed="${item.id===opts.selectedPresetId}"><b>${esc(item.builtin?tr('defaults'):item.name)}</b>${item.id===opts.defaultPresetId?`<small>${esc(tr('default'))}</small>`:''}</button>`).join('')}</div><p class="cl-lead">${esc(preset?.builtin||!preset?tr('defaults'):preset.name)}${preset?.id===opts.defaultPresetId?' · '+esc(tr('default')):''}</p>${textField(tr('presetName'),'presetName',state.presetName)}<div class="cl-actions">${button(tr('saveAs'),'save-as',{primary:true})}${button(tr('overwritePreset'),'update',{disabled:preset?.builtin})}${button(tr('setDefault'),'set-default',{disabled:preset?.id===opts.defaultPresetId})}${quiet(tr('delete'),'delete',{disabled:preset?.builtin})}</div><div data-cl-ask>${askView()}</div><p>${esc(tr(preset?.builtin?'builtinHint':'defaultHint'))}</p></div>`
      :`<div class="cl-advanced-grid"><section>${textField(tr('advancedArguments'),'advancedArguments',state.draft.advancedArguments,'--reserve-vram 2')}<p>${esc(tr('advancedHelp'))}</p><p>${esc(tr('headroomHelp'))}</p><label class="cl-checkbox"><input type="checkbox" data-cl-field="disableSmartMemory" ${state.draft.disableSmartMemory?'checked':''} ${opts.capabilities.flags.includes('--disable-smart-memory')?'':'disabled'}><span>${esc(tr('smartMemory'))}</span></label></section><section><div class="cl-path-row">${textField(tr('outputDirectory'),'outputDirectory',state.draft.outputDirectory)}${button(tr('browse'),'browse',{value:'outputDirectory'})}</div><div class="cl-path-row">${textField(tr('scriptPath'),'scriptPath',state.scriptPath)}${button(tr('importScript'),'import-script')}</div><p>${esc(tr('scriptHelp'))}</p></section></div><div class="cl-command-review"><div class="cl-actions">${button(tr('preview'),'preview')}</div><div data-cl-preview>${previewView()}</div></div>`;
    return `<dialog class="cl-settings-dialog" data-cl-settings data-panel="${panel}" aria-labelledby="cl-settings-title"><div class="cl-settings-page"><header><h2 id="cl-settings-title">${esc(tr(title))}</h2><button type="button" class="cl-word cl-close" data-cl-action="close-settings">${esc(tr('close'))}</button></header>${state.notice?`<p class="cl-notice">${esc(state.notice)}</p>`:''}${state.error?`<p class="cl-error" role="alert">${esc(state.error)}</p>`:''}<div class="cl-settings-body">${content}</div></div></dialog>`;
  }
  function paintSettings() {
    const slot=host?.querySelector('[data-cl-settings-slot]');if(!slot)return;
    const html=settingsView();
    if(painted.get(slot)!==html){
      const focused=slot.querySelector?.(':focus')?.dataset?.clField,top=slot.querySelector?.('.cl-settings-page')?.scrollTop||0;
      slot.innerHTML=html;painted.set(slot,html);
      const page=slot.querySelector?.('.cl-settings-page');if(page)page.scrollTop=top;
      if(focused){const field=slot.querySelector(`[data-cl-field="${focused}"]`);field?.focus?.();const end=field?.value?.length;if(end!=null)field.setSelectionRange?.(end,end);}
    }
    const dialog=slot.querySelector?.('[data-cl-settings]');
    if(dialog&&!dialog.open){dialog.showModal?.();dialog.addEventListener('cancel',()=>{state.settingsPanel='';state.question?.resolve(false);state.question=null;painted.delete(slot);dialog.remove();},{once:true});}
  }
  function openSettings(panel){host?.querySelector('dialog.comfy-environment-dialog [data-comfy="close-environment-details"]')?.click?.();state.sheet='';state.settingsPanel=panel;paintParts(true);const dialog=host?.querySelector('[data-cl-settings]');(panel==='presets'?dialog?.querySelector('[data-cl-field="presetName"]'):dialog?.querySelector('.cl-close'))?.focus?.();}
  function closeSettings(){const dialog=host?.querySelector('[data-cl-settings]'),slot=host?.querySelector('[data-cl-settings-slot]');state.settingsPanel='';if(state.question){state.question.resolve(false);state.question=null;}dialog?.close?.();dialog?.remove();if(slot)painted.delete(slot);put('[data-cl-options]',sayView());}

  /* ---------- the stream of start-up text ---------- */
  function streamRows() {
    const counts=new Map();
    return formatComfyLogEntries(state.snapshot?.logs?.entries||[],esc).map((row,index)=>{const id=row.seq??'i'+index,n=counts.get(id)||0;counts.set(id,n+1);return {...row,key:id+':'+n};});
  }
  const matches = row => (state.stream==='all'||row.stream===state.stream)&&(state.level==='all'||row.level===state.level)&&(!state.filter||row.text.toLowerCase().includes(state.filter.toLowerCase()));
  const filtering = () => state.stream!=='all'||state.level!=='all'||Boolean(state.filter);
  function filteredLogs() { return streamRows().filter(matches); }
  function groupLabel(group) {
    const facts=group.facts;
    if(group.kind==='command')return tr('gCommand');
    if(group.kind==='paths')return facts.count?tr('gPaths',{count:facts.count}):tr('gPathsPlain');
    if(group.kind==='python')return tr('gPython',{version:facts.version||''}).trim();
    if(group.kind==='device')return facts.name?tr('gDevice',{name:facts.name+(facts.gb?' · '+facts.gb+'GB':'')}):tr('gDevicePlain');
    if(group.kind==='comfy')return tr('gComfy',{version:facts.version||''}).trim();
    if(group.kind==='nodes')return facts.count?tr('gNodes',{count:facts.count}):tr('gNodesPlain');
    if(group.kind==='server')return facts.ready&&facts.port?tr('gServer',{port:facts.port}):tr('gServerPlain');
    return tr('gAfter');
  }
  function resetStream(){for(const element of view.lines.values())element.remove?.();for(const element of view.rows.values())element.remove?.();view.lines.clear();view.rows.clear();}
  function syncStream() {
    const pane=host?.querySelector('[data-cl-log-content]'),inner=pane?.querySelector?.('.cl-inner'),root=host?.querySelector('.cl-ignite');
    if(!inner||!root?.style)return;
    if(pane.offsetLeft)root.style.setProperty('--px',pane.offsetLeft+'px');
    const document=host.ownerDocument,snapshot=state.snapshot,runId=snapshot?.logs?.runId||'';
    const run=runId?(snapshot?.history?.find(row=>row.id===runId)||(snapshot?.runtime?.id===runId?snapshot.runtime:null)):null;
    const p=power(),starting=p==='starting'&&!state.logRunId,now=Date.now();
    let rows=streamRows();
    if(view.runId!==runId){resetStream();view.known=new Set(starting?[]:rows.map(row=>row.key));view.fresh.clear();view.runId=runId;view.primed=!starting;view.budget=0;}
    // While it starts, the lines of one poll come out one after another instead of in a block.
    let pending=0;const arrived=new Set();
    for(const row of rows){
      if(view.known.has(row.key))continue;
      if(starting&&view.budget<=0){pending++;continue;}
      if(starting)view.budget--;
      view.known.add(row.key);arrived.add(row.key);
      if(!starting&&view.primed)view.fresh.set(row.key,now+2400);
    }
    view.pending=pending;view.primed=true;
    for(const [key,until]of view.fresh)if(until<=now)view.fresh.delete(key);
    while(view.fresh.size>6)view.fresh.delete(view.fresh.keys().next().value);
    if(view.fresh.size){clearTimeout(view.timer);view.timer=setTimeout(()=>{if(host)syncStream();},2450);view.timer.unref?.();}
    rows=rows.filter(row=>view.known.has(row.key));
    const groups=launcherLogGroups(rows,run),finding=filtering();
    const left=root.querySelector('.cl-left'),runs=root.querySelector('.cl-runs'),tools=root.querySelector('.cl-tools'),runline=root.querySelector('.cl-runline');
    const W=Math.max(360,inner.clientWidth||0),SH=root.clientHeight||0,RUNSH=runs?.offsetHeight||0,EXTRA=(tools?.offsetHeight||0)+(runline?.offsetHeight||0);
    const AVAIL=Math.max(220,SH-78-RUNSH-EXTRA-16),ROW=Math.round(Math.max(30,Math.min(50,(AVAIL-130)/Math.max(8,groups.length)))),LH=21,XL=96,KEEP=9,PIN=3,TH=ROW*.5;
    inner.style.setProperty('--row',ROW+'px');
    const live=starting&&groups.length?groups.at(-1).kind:'';
    const usedRows=new Set(),usedLines=new Set();
    for(const group of groups){
      let element=view.rows.get(group.kind);
      if(!element){element=document.createElement('button');element.type='button';element.className='cl-row';element.dataset.clAction='group';element.dataset.value=group.kind;element.innerHTML='<span class="o"></span><span class="d"></span><span class="l"></span><span class="c"></span>';inner.append(element);view.rows.set(group.kind,element);}
      element.querySelector('.l').textContent=groupLabel(group);usedRows.add(group.kind);
    }
    for(const [kind,element]of view.rows)if(!usedRows.has(kind)){element.remove();view.rows.delete(kind);}
    const labelWidth=Math.max(120,...[...view.rows.values()].map(element=>element.querySelector('.l').offsetWidth||0))+28,XT=XL+labelWidth;
    const pitch=Math.max(3,Math.min(6,(W-XT-70)/48)),fit=Math.max(12,Math.floor((W-XT-24)/pitch));
    let y=6,last=6,pinned=0,shownGroups=0;
    for(const group of groups){
      const element=view.rows.get(group.kind),open=state.allOpen||state.openGroups.has(group.kind),visible=finding?group.lines.filter(matches):group.lines,asText=finding||open;
      element.style.width=W+'px';element.style.transform=`translateY(${y}px)`;
      element.classList.toggle('hid',!visible.length);element.classList.toggle('open',open&&!finding);element.classList.toggle('live',group.kind===live);
      element.classList.toggle('bad',p==='failed'&&!state.logRunId&&group===groups.at(-1));element.classList.toggle('done',group.kind!==live);
      element.setAttribute('aria-expanded',String(asText));
      element.querySelector('.o').textContent=group.kind==='after'?'':tr('seconds',{seconds:(group.offset||0).toFixed(1)});
      element.querySelector('.c').textContent=tr('lineCount',{count:group.lines.length});
      if(!visible.length)continue;
      const rowY=y;last=y;y+=ROW;shownGroups++;
      const marked=asText?[]:visible.filter(row=>row.level==='warning'||row.level==='error').slice(-PIN),pins=new Set(marked.map(row=>row.key));
      const from=Math.max(0,visible.length-(asText?400:fit));
      let tick=0,texts=0;
      visible.forEach((row,index)=>{
        const text=asText?index>=from:pins.has(row.key)||view.fresh.has(row.key)||(group.kind===live&&visible.length-1-index<KEEP);
        if(!text&&index<from)return;
        let line=view.lines.get(row.key);
        if(!line){
          line=document.createElement('div');
          line.className='cl-ln t-'+(row.level==='warning'?'w':row.level==='error'?'x':row.level==='success'?'s':row.stream==='system'?'y':'o')+(arrived.has(row.key)?' in':'');
          line.innerHTML=row.html+(['warning','error'].includes(row.level)&&/custom.nodes?|IMPORT FAILED|No module named/i.test(row.text)?` <a href="#comfy/custom-nodes">${esc(tr('viewNodeWarnings'))}</a>`:'');
          line.title=row.text;inner.append(line);view.lines.set(row.key,line);
        }
        usedLines.add(row.key);
        if(text){line.classList.remove('k');line.style.width=(W-XL-12)+'px';line.style.height=LH+'px';line.style.transform=`translate(${XL}px,${y}px)`;y+=LH+(pins.has(row.key)?3:0);texts++;if(pins.has(row.key))pinned++;}
        else{const height=5+Math.min(1,row.text.length/110)*(TH-5);line.classList.add('k');line.style.width=Math.max(2,pitch-2)+'px';line.style.height=height+'px';line.style.transform=`translate(${XT+tick*pitch}px,${rowY+ROW*.74-height}px)`;tick++;}
      });
      // The oldest lines of a very long stretch stay in the saved log.
      if(asText&&from>0)element.querySelector('.c').textContent=tr('olderHidden',{count:from});
      if(texts)y+=8;
    }
    for(const [key,element]of view.lines)if(!usedLines.has(key)){element.remove();view.lines.delete(key);}
    const all=inner.querySelector('.cl-all'),empty=inner.querySelector('[data-cl-empty]'),thread=inner.querySelector('.cl-thread');
    if(all){all.style.transform=`translateY(${y+10}px)`;all.textContent=tr(state.allOpen?'foldAll':'unfoldAll');all.hidden=finding||!shownGroups||p==='starting'||p==='stopping';}
    if(empty)empty.textContent=shownGroups?'':tr(rows.length?'noMatches':p==='starting'?'starting':'noLogs');
    if(thread){thread.style.top=(6+ROW/2)+'px';thread.style.height=Math.max(0,last-6)+'px';}
    inner.style.height=(y+56)+'px';
    // The whole block sits in the middle of the window, with past runs right beneath it.
    const closed=6+Math.max(1,shownGroups)*ROW+pinned*24+32+56,wanted=Math.min(AVAIL,Math.max(closed,y+56)),rest=Math.max(closed+EXTRA,left?.offsetHeight||0);
    if(!starting||!view.lift)view.lift=Math.max(78,Math.round((SH-rest-RUNSH)/2));
    root.style.setProperty('--lift',view.lift+'px');
    pane.style?.setProperty('--sh',Math.max(120,Math.min(wanted,SH-view.lift-RUNSH-EXTRA))+'px');
    if(starting){const over=(y+56)-(pane.clientHeight||0);if(over>0)pane.scrollTop=over;}
  }
  function levelsView(){
    const rows=streamRows();
    return ['all','warning','error'].map(level=>`<button type="button" class="cl-word" data-cl-action="level" data-value="${level}" aria-pressed="${state.level===level}">${esc(tr({all:'levelAll',warning:'warnings',error:'errors'}[level]))}${level==='all'?'':' '+rows.filter(row=>row.level===level).length}</button>`).join('');
  }
  function findView(){return `<input class="cl-find" data-cl-log-filter value="${esc(state.filter)}" placeholder="${esc(tr('findOutput'))}" aria-label="${esc(tr('filter'))}" spellcheck="false"><button type="button" class="cl-word" data-cl-action="sheet" data-value="stream" data-cl-anchor="stream" aria-expanded="${state.sheet==='stream'}" title="${esc(tr('stream'))}">${esc(tr(state.stream==='all'?'allStreams':state.stream))}</button>`;}
  function linksView(){
    const logId=state.snapshot?.logs?.runId,url=envId&&logId?'/api/comfy'+route('runtime/log-file')+'?runId='+encodeURIComponent(logId):'';
    return `<button type="button" class="cl-word" data-cl-action="copy" title="${esc(tr('copy'))}" ${off(!logId)}>${esc(tr('copyShort'))}</button><a class="cl-word ${logId?'':'cl-disabled'}" data-cl-download title="${esc(state.snapshot?.logs?.path||tr('download'))}" ${url?`href="${esc(url)}" download="comfy-${esc(logId)}.log"`:'aria-disabled="true"'}>${esc(tr('downloadShort'))}</a>`;
  }
  function runlineView(){
    if(!state.logRunId)return '';
    const run=(state.snapshot?.history||[]).find(row=>row.id===state.logRunId);
    return `<span>${esc(tr('runOf',{time:run?.startedAt?dayText(run.startedAt)+' '+clockText(run.startedAt):''}))}</span><button type="button" class="cl-word cl-back" data-cl-action="view-run" data-value="">${esc(tr('backToCurrent'))}</button>`;
  }

  /* ---------- past runs ---------- */
  const isCurrent = run => run.id===runtime().id&&runtime().owned&&['running','starting','starting-slow','stopping'].includes(runtime().state);
  function runInfo(run) {
    if(!run)return esc((state.snapshot?.history||[]).length?tr('runsInfo',{count:state.snapshot.history.length}):state.loaded?tr('noHistory'):'');
    const current=isCurrent(run),length=between(run.startedAt,current?Date.now():run.finishedAt||run.readyAt||run.startedAt);
    return `<b>${esc(dayText(run.startedAt)+' '+clockText(run.startedAt))}</b> · ${esc(current?tr('onNow'):tr('ranFor',{duration:duration(length)}))} · ${esc(run.readyAt?tr('tookReady',{seconds:between(run.startedAt,run.readyAt).toFixed(1)}):current?tr('headStarting'):tr('neverReady'))}${['interrupted','failed'].includes(run.state)?' · '+esc(tr(run.state)):''}${run.exitCode?' · '+esc(tr('exitLine',{code:run.exitCode})):''}${run.presetName?' · '+esc(run.presetName):''}`;
  }
  function runsView() {
    const runs=[...(state.snapshot?.history||[])].filter(run=>run.startedAt).reverse();let previous='';
    const ticks=runs.map((run,index)=>{
      const day=dayText(run.startedAt),first=day!==previous;previous=day;
      const current=isCurrent(run),length=between(run.startedAt,current?Date.now():run.finishedAt||run.readyAt||run.startedAt),height=14+86*Math.min(1,Math.log10(length+1)/4.6);
      return `<button type="button" class="cl-tk${first&&index?' day':''}${current?' cur':''}${run.state==='interrupted'?' int':''}${run.state==='failed'?' bad':''}${run.readyAt?'':' nr'}${state.logRunId===run.id?' sel':''}" data-cl-action="view-run" data-value="${current?'':esc(run.id)}" data-run="${esc(run.id)}" ${first?`data-day="${esc(day)}"`:''} aria-label="${esc(dayText(run.startedAt)+' '+clockText(run.startedAt))}" ${off()}><i style="height:${height.toFixed(0)}%"></i></button>`;
    }).join('');
    return `<div class="cl-rhead"><p class="cl-rinfo" data-cl-rinfo>${runInfo(state.logRunId?runs.find(run=>run.id===state.logRunId):null)}</p><a class="cl-word" href="#activity/all?domain=comfy&amp;scope=comfy-runtime">${esc(tr('activityHistory'))}</a></div><div class="cl-ticks">${ticks}</div>`;
  }

  /* ---------- drawing ---------- */
  function render(){
    const env=getEnvironment();
    if(!env?.id)return `<div class="cl-ignite cl-plain" data-mode="none"><div class="cl-left"><h1 class="cl-head">ComfyUI</h1><p class="cl-since">${esc(tr('noEnv'))}</p><div class="cl-sheet-env" data-cl-environment>${renderEnvironment()}</div></div></div>`;
    if(launcherIsRemote(env))return `<div class="cl-ignite cl-plain" data-mode="remote"><div class="cl-top" data-cl-top>${topView()}</div><div class="cl-left"><div data-cl-status><h1 class="cl-head">${esc(env.name||tr('title'))}</h1><p class="cl-since">${esc(tr('remoteLine',{state:tr('engine_'+engine()),url:env.url}))}</p></div><div class="cl-remote-notice"><h3>${esc(tr('remoteTitle'))}</h3><p>${esc(tr('remoteHelp'))}</p><p>${esc(tr(env.hasToken?'remoteTokenSaved':'remoteNoToken'))}</p></div><div class="cl-acts"><button type="button" class="cl-go" data-comfy="edit-env">${esc(tr('remoteEdit'))}</button></div></div><div class="cl-sheet${state.sheet==='env'?' on':''}" data-cl-sheet>${state.sheet==='env'?sheetView():''}</div></div>`;
    return `<div class="cl-ignite" data-mode="local" data-power="${power()}"><div class="cl-top" data-cl-top>${topView()}</div><div class="cl-left"><div data-cl-status>${statusView()}</div><div data-cl-error>${state.error&&!state.settingsPanel?`<p class="cl-error" role="alert">${esc(state.error)}</p>`:''}</div><div data-cl-notice>${state.notice&&!state.settingsPanel?`<p class="cl-notice">${esc(state.notice)}</p>`:''}</div><p class="cl-say" data-cl-options>${sayView()}</p><div class="cl-acts" data-cl-configuration-footer>${actsView()}</div></div><div class="cl-right"><div class="cl-runline" data-cl-runline>${runlineView()}</div><div class="cl-stream" data-cl-log-content tabindex="0" aria-label="${esc(tr('logs'))}"><div class="cl-inner"><i class="cl-thread"></i><p class="cl-empty" data-cl-empty></p><button type="button" class="cl-word cl-all" data-cl-action="unfold" hidden></button></div></div><div class="cl-tools"><span data-cl-levels>${levelsView()}</span><span data-cl-find>${findView()}</span><span data-cl-links>${linksView()}</span></div></div><div class="cl-runs" data-cl-recent-runs>${runsView()}</div><div class="cl-sheet${state.sheet?' on':''}" data-cl-sheet data-key="${esc(state.sheet)}">${sheetView()}</div><div class="cl-ask-slot" data-cl-ask>${state.settingsPanel?'':askView()}</div><div data-cl-settings-slot>${settingsView()}</div></div>`;
  }
  // Everything the screen can show, sheets and unfolded text included: the tests read this in one piece.
  function renderAll(){
    const keep={sheet:state.sheet,panel:state.settingsPanel};
    const sheets=state.loaded?['preset',...FIELDS,'stream'].map(key=>{state.sheet=key;return `<div data-sheet="${key}">${sheetView()}</div>`;}).join(''):'';
    const panels=state.loaded?['paths','advanced','presets'].map(panel=>{state.settingsPanel=panel;return settingsView();}).join(''):'';
    state.sheet=keep.sheet;state.settingsPanel=keep.panel;
    return render()+`<div data-sheet="env">${renderEnvironment()}</div>`+sheets+panels+`<div data-lines>${filteredLogs().map(row=>`<div class="cl-ln cl-log-${esc(row.stream)}${row.level?' cl-level-'+row.level:''}">${row.html}</div>`).join('')}</div>`;
  }
  function put(selector,html){const node=host?.querySelector(selector);if(!node)return null;if(painted.get(node)!==html){node.innerHTML=html;painted.set(node,html);}return node;}
  function noteState() {
    const now=power(),wasStarting=view.lastState==='starting';
    if(wasStarting&&now==='on'){state.justOn=true;clearTimeout(view.justTimer);view.justTimer=setTimeout(()=>{state.justOn=false;if(host)paintLive();},2600);view.justTimer.unref?.();}
    if(now==='starting'&&!wasStarting){view.lift=0;state.allOpen=false;state.openGroups.clear();}
    view.lastState=now;
  }
  function paintHead() {
    const slot=host?.querySelector('[data-cl-status]');if(!slot)return;
    const before=slot.querySelector?.('.cl-head')?.dataset?.head,html=statusView();
    if(painted.get(slot)===html)return;
    slot.innerHTML=html;painted.set(slot,html);
    const head=slot.querySelector?.('.cl-head');
    if(head&&before&&before!==head.dataset.head)head.animate?.([{opacity:0,transform:'translateY(14px)',filter:'blur(6px)'},{opacity:1,transform:'none',filter:'none'}],{duration:520,easing:'cubic-bezier(.2,.85,.2,1)'});
  }
  function paintParts(full) {
    const root=host?.querySelector('.cl-ignite');if(!root||root.dataset.mode!=='local')return;
    noteState();
    root.dataset.power=power();
    put('[data-cl-top]',topView());paintHead();
    if(full){
      const error=host.querySelector('[data-cl-error]');if(error)error.innerHTML=state.error&&!state.settingsPanel?`<p class="cl-error" role="alert">${esc(state.error)}</p>`:'';
      put('[data-cl-notice]',state.notice&&!state.settingsPanel?`<p class="cl-notice">${esc(state.notice)}</p>`:'');
      put('[data-cl-options]',sayView());put('[data-cl-find]',findView());
      paintSettings();paintAsk();
    }
    put('[data-cl-configuration-footer]',actsView());
    put('[data-cl-levels]',levelsView());put('[data-cl-links]',linksView());put('[data-cl-recent-runs]',runsView());
    put('[data-cl-runline]',runlineView())?.classList?.toggle('on',Boolean(state.logRunId));
    if(full)paintSheet();
    syncStream();
    if(full)placeSheet();
  }
  function paint() {
    if(!host)return;
    const root=host.querySelector('.cl-ignite'),next=mode();
    if(!root||root.dataset?.mode!==next||next!=='local'){host.innerHTML=render();view.lines.clear();view.rows.clear();view.runId=null;}
    paintParts(true);
  }
  function paintLive() { if(host)paintParts(false); }
  function paintSageCapabilities() { if(state.sheet==='attention')paintSheet(); }
  function refresh({initial=false,checkCapabilities=false}={}) {
    const generation=epoch,id=envId;if(!id||launcherIsRemote(getEnvironment()))return Promise.resolve();
    const current=()=>generation===epoch&&id===envId&&getEnvironment()?.id===id;
    if(checkCapabilities)capabilityRefreshRequested=true;
    initial=initial||!state.loaded;
    if(refreshTask)return refreshTask;
    const task=(async()=>{
      try {
        let options=null;
        for(;;){
          if(runtimeMutation)await runtimeMutation.catch(()=>{});
          if(!current())return;
          const revision=logRevision,runId=state.logRunId;
          let snapshot;
          try{snapshot=await api(`/environments/${encodeURIComponent(id)}/runtime`+(runId?'?runId='+encodeURIComponent(runId):''));}
          catch(error){if(!current())return;if(revision!==logRevision)continue;throw error;}
          if(!current())return;
          const capabilities=state.options?.capabilities;
          const preparing=capabilities?.dependencyCheck==='sage-managed-receipt'&&['queued','running','unverified'].includes(capabilities.accelerators?.sage?.status);
          if(!options&&(initial||capabilityRefreshRequested||preparing))options=await api(`/environments/${encodeURIComponent(id)}/launch-options`);
          if(!current())return;
          // A history choice can change while this poll is in flight. Read the
          // latest choice next, without showing the earlier run's response.
          if(revision!==logRevision)continue;
          const previousState=state.snapshot?.runtime?.state;
          state.snapshot=snapshot;reportRuntime(id,snapshot.runtime?.state);
          if(options){
            if(initial){state.options=options;state.draft={...defaults(),...structuredClone(options.config)};state.presetName=selected()?.builtin?'':selected()?.name||'';state.loaded=true;}
            else if(options.capabilities&&!equal(state.options.capabilities,options.capabilities)){
              state.options={...state.options,capabilities:structuredClone(options.capabilities)};paintSageCapabilities();
            }
            if(initial||capabilityRefreshRequested){state.error='';const panel=host?.querySelector('[data-cl-error]');if(panel)panel.innerHTML='';}
            capabilityRefreshRequested=false;
          }
          if(initial)paint();else paintLive();
          if(previousState!==snapshot.runtime?.state)onChange({kind:'runtime',runtime:runtime()});
          return;
        }
      } catch(error){if(current()&&error.name!=='AbortError'){state.error=error.message;const panel=host?.querySelector('[data-cl-error]');if(panel)panel.innerHTML=`<p class="cl-error" role="alert">${esc(error.message)}</p>`;}}
    })().finally(()=>{if(generation===epoch&&refreshTask===task)refreshTask=null;});
    refreshTask=task;
    return task;
  }
  async function changeRuntime(action,body){
    const generation=epoch,url=route('runtime/'+action);
    logRevision++;
    const pending=Promise.resolve().then(()=>{if(generation!==epoch)throw new DOMException('The selected environment changed.','AbortError');return api(url,body);});
    runtimeMutation=pending;
    try{
      const snapshot=await pending;if(generation!==epoch)return false;
      state.snapshot=snapshot;state.logRunId='';logRevision++;reportRuntime(envId,snapshot.runtime?.state);
      onChange({kind:'runtime',runtime:runtime()});
      return true;
    }finally{if(generation===epoch&&runtimeMutation===pending)runtimeMutation=null;}
  }
  async function launch(action){
    if(!state.loaded||!state.options||runtime().state==='stopping')return;
    const generation=epoch,id=envId,presetId=state.options.selectedPresetId;
    // Validate the options captured by this click. Edits made while validation
    // is pending remain in the draft for the next launch.
    const config=structuredClone(state.draft);
    state.preview=null;
    const plan=await api(`/environments/${encodeURIComponent(id)}/launch-options/preview`,{config});
    if(generation!==epoch||id!==getEnvironment()?.id)return;
    await changeRuntime(action,{config:plan.config,presetId});
  }
  async function act(task,{notifyFailure=false}={}) {if(state.busy)return;const generation=epoch;state.busy=true;state.error='';paint();try{await task();}catch(error){if(generation===epoch&&error.name!=='AbortError'){state.error=error.message||tr('error');if(notifyFailure)toast(state.error,{kind:'error'});}}finally{if(generation===epoch){state.busy=false;paint();}}}
  async function setOptions(result){state.options=result;state.draft={...defaults(),...structuredClone(result.config)};state.presetName=selected()?.builtin?'':selected()?.name||'';state.preview=null;}
  async function addModelFolder(folder,{convertOverride=false}={}) {
    if(!folder)return;
    const generation=epoch;
    const existing=[...automaticConfigs(),...configuredPaths()].find(entry=>entry.exists!==false&&entry.completeRootMapping===true&&folderNames(entry).some(path=>pathKey(path)===pathKey(folder)));
    if(!existing){
      const result=await api(route('launch-options/model-paths'),{folder});
      if(generation!==epoch)return;
      if(!result?.path)throw new Error(tr('modelFolderFailed'));
      state.draft.extraModelPathsConfigs=[...new Set([...state.draft.extraModelPathsConfigs,result.path])];
      state.options.modelPaths={...modelPathInfo(),configs:[...(modelPathInfo().configs||[]).filter(entry=>pathKey(entry.path)!==pathKey(result.path)),{managed:true,folder,folders:[folder],...result}]};
    }
    if(convertOverride){state.draft.modelsDirectory='';state.overrideOpen=false;}
    state.notice=tr(convertOverride?'modelFolderConverted':existing?'modelFolderAlreadyLinked':'modelFolderAdded');
    state.preview=null;
  }
  async function selectFolder(field) {
    if(state.picking||state.busy||!['outputDirectory','modelsDirectory','modelRoot'].includes(field))return;
    const generation=epoch;
    const root=getEnvironment()?.root?.replace(/[\\/]+$/, '')||'';
    const existing=field==='modelRoot'?state.modelRoot:state.draft[field];
    const initialPath=existing||(root?root+'/'+(field==='outputDirectory'?'output':'models'):'');
    state.picking=true;
    try {
      const path=await pickFolder({initialPath,title:tr(field),signal:controller?.signal});
      if(generation!==epoch||!path)return;
      if(field==='modelRoot'){state.modelRoot=path;await act(()=>addModelFolder(path));}
      else {state.draft[field]=path;state.preview=null;state.error='';paint();}
    } catch(error) {if(generation===epoch&&error.name!=='AbortError'){state.error=error.message;paint();}}
    finally {
      if(generation===epoch){state.picking=false;const button=host?.querySelector(field==='modelRoot'?'[data-cl-action="add-model-folder"]':`[data-cl-action="browse"][data-value="${field}"]`);if(button){button.disabled=state.busy;button.focus?.();}}
    }
  }
  function setDraft(key,value) {
    state.draft[key]=value;state.preview=null;
    const preview=host?.querySelector('[data-cl-preview]');if(preview)preview.innerHTML='';
    if(key==='modelsDirectory'){const actions=host?.querySelector('[data-cl-override-actions]');if(actions)actions.hidden=!state.draft.modelsDirectory;}
    put('[data-cl-options]',sayView());put('[data-cl-configuration-footer]',actsView());
  }
  function input(event) {
    const target=event.target,key=target.dataset?.clField;
    if(key){
      if(['presetName','scriptPath','modelRoot'].includes(key))state[key]=target.value;
      else if(Object.hasOwn(state.draft,key))setDraft(key,key==='disableSmartMemory'?target.checked:key==='extraModelPathsConfigs'?target.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean):target.value);
      return;
    }
    if(target.matches?.('[data-cl-log-filter]')||Object.hasOwn(target.dataset||{},'clLogFilter')){state.filter=target.value;paintLive();}
  }
  async function choosePreset(id,revert=()=>{}) {
    if(dirty()&&!(await ask(tr('discardQuestion'),tr('discardYes')))){revert();return;}
    state.sheet='';
    await act(async()=>setOptions(await api(route('launch-options/presets'),{action:'select',id})));
  }
  function setStartWithApp(value){return act(async()=>{await setOptions(await api(route('launch-options/presets'),{action:'startWithApp',value}));toast(tr(value?'startWithAppOn':'startWithAppOff'),{kind:'success'});});}
  function viewRun(id){state.logRunId=id||'';logRevision++;return state.busy?refresh():act(()=>refresh());}
  async function click(event) {
    const target=event.target.closest?.('[data-cl-action]'),action=target?.dataset.clAction,value=target?.dataset.value;
    if(state.sheet&&action!=='sheet'&&!event.target.closest?.('[data-cl-sheet]'))closeSheet();
    if(state.sheet==='env'&&event.target.closest?.('[data-cl-sheet] [data-comfy]:not([data-comfy="select-env"])'))queueMicrotask(closeSheet);
    if(!target||target.disabled)return;
    if(action==='sheet'){openSheet(value);return;}
    if(action==='answer'){answer(value==='yes');return;}
    if(launcherIsRemote(getEnvironment()))return;
    if(action==='settings'){openSettings(value);return;}
    if(action==='close-settings'){closeSettings();paintParts(true);return;}
    if(action==='level'){state.level=value;paintLive();return;}
    if(action==='stream'){state.stream=value;state.sheet='';put('[data-cl-find]',findView());paintSheet();paintLive();return;}
    if(action==='group'){if(state.allOpen){state.allOpen=false;state.openGroups.clear();}else if(state.openGroups.has(value))state.openGroups.delete(value);else state.openGroups.add(value);syncStream();return;}
    if(action==='unfold'){state.allOpen=!state.allOpen;state.openGroups.clear();syncStream();return;}
    if(action==='pick'){const field=target.dataset.field;if(Object.hasOwn(state.draft,field)){state.sheet='';setDraft(field,value);paintSheet();}return;}
    if(action==='preset'){if(value!==state.options?.selectedPresetId)await choosePreset(value);else closeSheet();return;}
    if(action==='auto'){await setStartWithApp(!state.options?.startWithApp);return;}
    if(action==='view-run'){await viewRun(value);return;}
    if(action==='reset-draft'){state.draft={...defaults(),...structuredClone(runtime().owned&&runtime().config?runtime().config:selected()?.config||{})};state.preview=null;paint();return;}
    if(action==='cancel-preview'){state.preview=null;paint();return;}
    if(action==='refresh'){await refresh({checkCapabilities:true});return;}
    if(action==='browse'){await selectFolder(value);return;}
    if(action==='add-model-folder'){await selectFolder('modelRoot');return;}
    if(action==='delete'&&!(await ask(tr('deleteQuestion'),tr('delete'))))return;
    await act(async()=>{
      if(action==='start'||action==='restart')await launch(action);
      else if(action==='preview'){const generation=epoch,config=structuredClone(state.draft),result=await api(route('launch-options/preview'),{config});if(generation===epoch&&equal(config,state.draft))state.preview=result;}
      else if(action==='stop')await changeRuntime('stop',{});
      else if(['save-as','update','set-default','delete'].includes(action)){const generation=epoch,result=await api(route('launch-options/presets'),{action:action==='set-default'?'default':action==='delete'?'delete':'save',...(action!=='save-as'?{id:state.options.selectedPresetId}:{}),name:state.presetName,config:state.draft});if(generation!==epoch)return;await setOptions(result);if(generation!==epoch)return;const message=action==='delete'?(getLocale()==='ko'?'프리셋을 제거했습니다.':'Preset removed.'):action==='set-default'?(getLocale()==='ko'?'기본 프리셋을 설정했습니다.':'Default preset set.'):tr('saved');toast(message,{kind:'success'});}
      else if(action==='convert-model-override')await addModelFolder(state.draft.modelsDirectory,{convertOverride:true});
      else if(action==='clear-model-override'){state.draft.modelsDirectory='';state.overrideOpen=false;state.preview=null;state.notice=tr('defaultModelsRestored');}
      else if(action==='remove-model-folder'){state.draft.extraModelPathsConfigs=state.draft.extraModelPathsConfigs.filter(path=>pathKey(path)!==pathKey(value));state.preview=null;state.notice=tr('modelFolderUnlinked');}
      else if(action==='import-script'){const result=await api(route('launch-options/import-script'),{path:state.scriptPath});state.draft={...defaults(),...result.config};state.preview=result;state.notice=tr('imported');}
      else if(action==='copy'){try{await clipboard(filteredLogs().map(row=>`[${row.at}] [${row.stream}] ${row.text}`).join('\n'));toast(tr('copied'),{kind:'success'});}catch(error){toast(error.message||tr('error'),{kind:'error'});throw error;}}
    },{notifyFailure:['save-as','update','set-default','delete'].includes(action)});
  }
  function change(event) {
    const target=event.target;
    if(Object.hasOwn(target.dataset||{},'clPreset')){const prior=state.options?.selectedPresetId;void choosePreset(target.value,()=>{target.value=prior;});}
    else if(Object.hasOwn(target.dataset||{},'clStartWithApp'))void setStartWithApp(target.checked);
    else if(Object.hasOwn(target.dataset||{},'clHistory'))void viewRun(target.value);
    else if(Object.hasOwn(target.dataset||{},'clStream')){state.stream=target.value;paintLive();}
    else {input(event);if(target.dataset?.clField==='extraModelPathsConfigs')paint();}
  }
  function hover(event) {
    const tick=event.target.closest?.('.cl-tk'),info=host?.querySelector('[data-cl-rinfo]');if(!info)return;
    if(event.type==='mouseover'&&!tick)return;
    const runs=state.snapshot?.history||[],run=event.type==='mouseover'?runs.find(row=>row.id===tick.dataset.run):state.logRunId?runs.find(row=>row.id===state.logRunId):null;
    info.innerHTML=runInfo(run);
  }
  function beat() {
    if(!host?.isConnected||globalThis.document?.hidden||power()!=='starting')return;
    const seconds=elapsed(),label=host.querySelector('[data-cl-sec]'),root=host.querySelector('.cl-ignite');
    if(label)label.textContent=tr('seconds',{seconds:seconds.toFixed(1)});
    root?.style?.setProperty('--heat',Math.min(1,seconds/usualStart()).toFixed(2));
    if(view.pending>0){view.budget=Math.max(1,Math.ceil(view.pending/6));syncStream();}
    if(!state.busy&&Date.now()-view.lastPoll>420){view.lastPoll=Date.now();void refresh();}
  }
  function unmount(){epoch++;controller?.abort();picker.cancel();layoutObserver?.disconnect();layoutObserver=null;clearInterval(timer);clearInterval(clock);clearTimeout(view.timer);clearTimeout(view.justTimer);timer=null;clock=null;state.question?.resolve(false);state.question=null;host=null;refreshTask=null;runtimeMutation=null;capabilityRefreshRequested=false;view.lines.clear();view.rows.clear();view.runId=null;view.lastState='';}
  function mount(nextHost){
    unmount();host=nextHost;envId=getEnvironment()?.id||'';
    Object.assign(state,{loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,preview:null,logRunId:'',notice:'',picking:false,modelRoot:'',overrideOpen:false,yamlOpen:false,settingsPanel:'',sheet:'',justOn:false,allOpen:false});state.openGroups.clear();
    controller=new AbortController();const signal=controller.signal;
    host.addEventListener('click',click,{signal});host.addEventListener('input',input,{signal});host.addEventListener('change',change,{signal});
    host.addEventListener('mouseover',hover,{signal});host.addEventListener('mouseout',hover,{signal});
    host.addEventListener('keydown',event=>{if(event.key!=='Escape')return;if(state.sheet)closeSheet();else if(state.settingsPanel)closeSettings();},{signal});
    host.addEventListener('toggle',event=>{const kind=event.target.dataset?.clDetails;if(kind==='yaml')state.yamlOpen=event.target.open;if(kind==='override')state.overrideOpen=event.target.open;},{signal,capture:true});
    paint();
    const relayout=()=>{if(host){syncStream();placeSheet();}};
    if(globalThis.ResizeObserver){layoutObserver=new ResizeObserver(relayout);layoutObserver.observe(host);}
    globalThis.addEventListener?.('resize',relayout,{signal});globalThis.addEventListener?.('awiw:uiscalechange',relayout,{signal});
    void refresh({initial:true});
    timer=setInterval(()=>{if(host?.isConnected&&!state.busy&&!globalThis.document?.hidden){view.lastPoll=Date.now();void refresh();}},1200);timer.unref?.();
    clock=setInterval(beat,100);clock.unref?.();
    return()=>unmount();
  }
  function refreshEnvironment(){
    if(!host)return;
    const slot=host.querySelector('[data-cl-environment]');
    if(slot){
      const disclosures=new Map([...slot.querySelectorAll('.comfy-registration')].map((row,index)=>[row.dataset.comfyDisclosure||String(index),row.open]));
      slot.innerHTML=renderEnvironment();
      slot.querySelectorAll('.comfy-registration').forEach((row,index)=>{const open=disclosures.get(row.dataset.comfyDisclosure||String(index));if(open!==undefined)row.open=open;});
    }
    if(mode()==='local')paintLive();else paint();
  }
  return {render,renderAll,mount,unmount,refresh,refreshEnvironment};
}
