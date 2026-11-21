import { t, getLocale } from './i18n.js';
import './locales/comfy-launcher.js';
import { createFolderPicker } from './folder-picker.js';
import { formatComfyLogEntries } from './comfy-launcher-log-format.js';
import {launcherIsRemote,launcherConfigurationChanges,launcherMetrics,launcherStartupMilestones,launcherLogLabel} from './comfy-launcher-presentation.js';
import { logicalRect, logicalViewport } from './ui-geometry.js';
export { cleanComfyOutput, classifyComfyOutput, formatComfyLogLines, formatComfyLogEntries } from './comfy-launcher-log-format.js';
const tr = (key, values) => t('comfyLauncher.' + key, values);
const defaults = () => ({ memory:'automatic',manager:'disabled',attention:'automatic',previewMethod:'default',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:'' });
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const quote = args => args.map(value => /\s|"/.test(value) ? JSON.stringify(value) : value).join(' ');
export function createComfyLauncher({ api, esc: escapeHtml, icon = () => '', toast = () => {}, onChange = () => {}, getEnvironment = () => null, renderEnvironment = () => '', confirm = message => globalThis.confirm(message), clipboard = value => navigator.clipboard.writeText(value), chooseFolder, folderPicker } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const state = { loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,pathsOpen:true,advancedOpen:false,yamlOpen:false,overrideOpen:false,presetName:'',preview:null,scriptPath:'',modelRoot:'',notice:'',logRunId:'',stream:'all',level:'all',filter:'',follow:true,picking:false,settingsPanel:'' };
  let host, controller, timer, epoch=0, refreshTask=null, runtimeMutation=null, logRevision=0, envId='', logSignature='', layoutObserver, capabilityRefreshRequested=false;
  const picker=folderPicker||createFolderPicker({esc,icon});

  const pickFolder=chooseFolder||((options)=>picker.choose(options));
  const route = action => `/environments/${encodeURIComponent(envId)}/${action}`;
  const selected = () => state.options?.presets?.find(item=>item.id===state.options.selectedPresetId);
  const dirty = () => !equal(state.draft,{...defaults(),...selected()?.config});
  const runtime = () => state.snapshot?.runtime || {state:'stopped',owned:false};
  const button = (label, action, {primary=false,disabled=false,value=''}={}) => `<button type="button" class="button ${primary?'primary':''}" data-cl-action="${action}" data-value="${esc(value)}" ${disabled||state.busy?'disabled':''}>${esc(label)}</button>`;
  const textField = (label,key,value,placeholder='') => `<label class="field"><span>${esc(label)}</span><input data-cl-field="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`;
  const stamp = value => value ? new Date(value).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : '';
  function statusView(){
    if(launcherIsRemote(getEnvironment()))return `<div class="cl-runtime-heading"><div><div class="cl-runtime-title"><h2>${esc(getEnvironment().name||tr('title'))}</h2><span class="status-pill ${getEnvironment().connection==='connected'?'success':''}">${esc(getEnvironment().connection||'')}</span></div><code class="cl-runtime-location">${esc(getEnvironment().url)}</code></div><button type="button" class="button" data-comfy="check">${esc(tr('refresh'))}</button></div>`;
    const r=runtime(),env=getEnvironment()||{},status=state.loaded?r.state||'stopped':'loading',label=tr('status_'+(status==='starting-slow'?'starting':status));
    return `<div class="cl-runtime-heading"><div><div class="cl-runtime-title"><h2>${esc(env.name||tr('title'))}</h2><span class="status-pill ${r.state==='running'?'success':''}" data-state="${esc(r.state||'stopped')}" title="${esc(tr(status))}" role="status">${esc(label)}</span></div><code class="cl-runtime-location" title="${esc(env.root||env.url||'')}">${esc(env.root||env.url||'')}</code></div><div class="cl-actions"><button type="button" class="button" data-comfy="workspace">${esc(tr('workspace'))}</button>${r.owned?button(tr('restart'),'restart',{disabled:r.state==='stopping'})+button(tr('stop'),'stop',{disabled:r.state==='stopping'}):button(tr(dirty()?'startOnce':'start'),'start',{primary:true,disabled:!state.loaded})}${button(tr('refresh'),'refresh')}</div></div>`;
  }
  function metricsView(){
    const facts=launcherMetrics(getEnvironment(),runtime()),gb=value=>(value/1073741824).toFixed(1),empty=tr('noMeasurement');
    const memory=(used,total)=>total!==null?`<strong>${used===null?'—':gb(used)} <small>/ ${gb(total)} GB</small></strong>${used!==null?`<progress max="${total}" value="${used}"></progress>`:''}`:`<strong class="cl-metric-empty">${esc(empty)}</strong>`;
    return `<div class="cl-metric"><span title="${esc(facts.device)}">${esc(facts.device||tr('metricsGpu'))}</span>${memory(facts.vramUsed,facts.vramTotal)}</div><div class="cl-metric"><span>${tr('metricsRam')}</span>${memory(facts.ramUsed,facts.ramTotal)}</div><div class="cl-metric"><span>${tr('metricsComfy')}</span><strong>${esc(facts.comfyVersion||'—')}</strong><small>${esc(tr('updateNotChecked'))}</small></div><div class="cl-metric"><span>${tr('metricsPython')}</span><strong title="${esc(facts.pythonVersion)}">${esc(facts.pythonVersion.split(/\s+/)[0]||'—')}</strong><small>${esc(facts.torchVersion)}</small></div><div class="cl-metric"><span>${tr('metricsProcess')}</span><strong>${facts.pid?'PID '+esc(facts.pid):'—'}</strong><small>${esc(facts.port)}</small></div>`;
  }
  function configurationFooter(){const changes=launcherConfigurationChanges(state.draft,runtime());return `<div class="cl-configuration-summary" ${changes.length?'data-changed':''}><strong>${esc(changes.length?tr('changedCount',{count:changes.length}):runtime().owned?tr('unchanged'):tr('nextStart'))}</strong>${changes.length?`<small>${changes.map(key=>esc(tr(key))).join(' · ')}</small>`:''}</div><div class="cl-actions">${button(tr('resetDraft'),'reset-draft',{disabled:!dirty()&&!changes.length})}${button(tr('saveAs'),'save-as',{disabled:!state.loaded})}</div>${runtime().owned?button(tr('applyRestart'),'restart',{primary:true,disabled:runtime().state==='stopping'}):button(tr('startOnce'),'start',{primary:true,disabled:!state.loaded})}`;}
  function paintConfiguration(){
    const changes=launcherConfigurationChanges(state.draft,runtime());
    for(const field of host?.querySelectorAll?.('[data-cl-field]')||[]){const label=field.closest?.('label');if(label)label.toggleAttribute('data-cl-changed',changes.includes(field.dataset.clField));}
    const footer=host?.querySelector('[data-cl-configuration-footer]');if(footer)footer.innerHTML=configurationFooter();
  }
  function recentRunsView(){return `<h3>${esc(tr('recentRuns'))}</h3>${(state.snapshot?.history||[]).slice(0,3).map(run=>`<button type="button" data-cl-action="view-run" data-value="${esc(run.id)}" class="cl-history-row" title="${esc(run.error||stamp(run.startedAt))}" ${state.busy?'disabled':''}><time>${esc(stamp(run.startedAt))}</time><span data-state="${esc(run.state)}">${esc(tr(run.state))}${run.exitCode!=null?' · '+esc(run.exitCode):''}</span></button>`).join('')||`<small class="muted">${esc(tr('noHistory'))}</small>`}`;}
  function startupView(){return launcherStartupMilestones(state.snapshot).map(row=>`<span class="cl-startup-step" title="${esc(row.text)}"><i></i>${esc(tr({python:'startupPython',nodes:'startupNodes',paths:'startupPaths',ready:'startupReady'}[row.kind]))}<time>${esc(row.at?new Date(row.at).toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US',{hour12:false}):'')}</time></span>`).join('');}
  function runtimeNoticesView() {
    const r=runtime();
    return `${r.state==='starting-slow'?`<p class="cl-notice">${tr('slowHelp')}</p>`:''}${r.error?`<p class="cl-error" role="status">${esc(r.error)}</p>`:''}${r.logError?`<p class="cl-error">${tr('logError')}: ${esc(r.logError)}</p>`:''}`;
  }
  function optionSelect(field) {
    return `<label class="field"><span>${tr(field)}</span><select data-cl-field="${field}">${optionRows(field)}</select></label>`;
  }
  function optionRows(field) {
    const fallback={memory:['automatic','normal_vram','high_vram','conserve_vram','no_vram','cpu','gpu_only','dynamic_off'],manager:['disabled','enabled','background','legacy'],attention:['automatic','sage','flash','pytorch','split','quad','ck'],previewMethod:['default','none','auto','latent2rgb','taesd']};
    const entries=state.options?.capabilities?.[field] || fallback[field].map(id=>({id,available:id==='automatic'||id==='disabled'||id==='default'}));
    return entries.map(item=>{
      const managedSage=field==='attention'&&item.id==='sage'&&state.options?.capabilities?.dependencyCheck==='sage-managed-receipt';
      const unavailable=managedSage&&item.flagSupported===true&&item.dependencyReady===false?'sageSetupRequired':'unsupported';
      return `<option value="${item.id}" ${state.draft[field]===item.id?'selected':''} ${item.available?'':'disabled'}>${esc(tr(managedSage?'sage2':field==='previewMethod'?'preview_'+item.id:item.id))}${item.available?'':' · '+esc(tr(unavailable))}</option>`;
    }).join('');
  }
  function optionHelp() {
    const flags=state.options?.capabilities?.flags||[],advanced=String(state.draft.advancedArguments||'');
    const dynamicDisabled=state.draft.memory==='conserve_vram'||state.draft.memory==='dynamic_off'||/(?:^|\s)--disable-dynamic-vram(?:\s|=|$)/.test(advanced);
    const memoryKey=state.draft.memory==='cpu'?'memoryCpuHelp':dynamicDisabled?'memoryConserveHelp':state.draft.memory==='automatic'&&flags.includes('--vram-headroom')?'memoryAutomaticHelp':state.draft.memory==='high_vram'||state.draft.memory==='gpu_only'?'memoryResidentHelp':'';
    const previewKey=/(?:^|\s)--preview-method(?:\s|=|$)/.test(advanced)?'previewAdvancedHelp':state.draft.previewMethod==='taesd'?'previewTinyHelp':state.draft.previewMethod==='default'?'previewDefaultHelp':'previewHelp';
    const capabilities=state.options?.capabilities,sageMode=capabilities?.attention?.find(item=>item.id==='sage'),sage=capabilities?.accelerators?.sage;
    let sageHelp='';
    if(capabilities?.dependencyCheck==='sage-managed-receipt'&&sageMode?.flagSupported===true){
      const ready=sageMode.dependencyReady===true&&sage?.status==='ready';
      const key=ready?'sageReadyHelp':['queued','running'].includes(sage?.status)?'sagePreparingHelp':sage?.status==='failed'?'sageFailedHelp':sage?.status==='unsupported'?'sageUnsupportedHelp':'sageSetupHelp';
      sageHelp=`<p class="muted small" data-cl-sage-status>${esc(tr(key,{version:sage?.version||'2'}))}</p>`;
    }
    return `${memoryKey?`<p class="muted small">${tr(memoryKey)}</p>`:''}<p class="muted small">${tr(previewKey)}</p>${sageHelp}`;
  }
  const pathKey = value => {
    const path=String(value||'').trim().replaceAll('\\','/').replace(/\/+$/,'');
    return /^(?:[a-z]:|\/\/)/i.test(path)?path.toLowerCase():path;
  };
  const modelPathInfo = () => state.options?.modelPaths || {};
  const automaticConfigs = () => modelPathInfo().automaticConfigs || [];
  const configuredPaths = () => state.draft.extraModelPathsConfigs.map(path => (modelPathInfo().configs||[]).find(item=>pathKey(item.path)===pathKey(path))||{path,folders:[],categories:[]});
  const folderNames = entry => entry.folders?.length?entry.folders:entry.folder?[entry.folder]:[];
  function modelPathCard(entry, automatic=false) {
    const folders=folderNames(entry),categories=entry.categories||[];
    return `<li class="cl-model-link"><div class="cl-model-link-main"><div class="cl-model-link-heading"><strong>${esc(folders.length?tr('linkedModelFolder'):tr('externalModelConfig'))}</strong><span class="cl-path-badge">${tr(automatic?'automaticModelConfig':entry.managed?'managedModelConfig':'externalModelConfig')}</span></div>${folders.length?folders.map(folder=>`<div class="cl-model-folder">${esc(folder)}</div>`).join(''):`<div class="cl-model-folder">${esc(entry.path)}</div>`}${categories.length?`<details class="cl-model-categories"><summary>${tr('modelCategoryCount',{count:categories.length})}</summary><small class="muted">${esc(categories.join(' · '))}</small></details>`:''}${entry.exists===false?`<small class="cl-path-error">${tr('missingModelConfig')}</small>`:entry.readable===false?`<small class="muted">${tr('unreadModelConfig')}</small>`:''}${automatic?`<small class="muted">${tr('automaticModelConfigHelp')}</small>`:''}</div>${automatic?'':`<button type="button" class="button cl-unlink" data-cl-action="remove-model-folder" data-value="${esc(entry.path)}" aria-label="${esc(tr('unlinkModelFolder'))}: ${esc(folders.join(', ')||entry.path)}" ${state.busy?'disabled':''}>${tr('unlinkModelFolder')}</button>`}</li>`;
  }
  function pathsView() {
    const defaultPath=modelPathInfo().defaultModelsDirectory||(getEnvironment()?.root?getEnvironment().root.replace(/[\\/]+$/,'')+'/models':'');
    const automatic=automaticConfigs(),added=configuredPaths();
    return `<details data-cl-details="paths" ${state.pathsOpen?'open':''}><summary title="${esc(tr('modelPathsPending'))}">${tr('paths')}</summary>
      <section class="cl-model-path-section"><h3>${tr('defaultModelsDirectory')}</h3><div class="cl-default-model-path">${esc(defaultPath||tr('installationDefault'))}</div>
        <details class="cl-path-advanced" data-cl-details="override" ${state.overrideOpen||state.draft.modelsDirectory?'open':''}><summary>${tr('overrideModelsDirectory')}</summary><p class="muted small">${tr('modelsOverrideHelp')}</p><div class="cl-path-row">${textField(tr('modelsDirectory'),'modelsDirectory',state.draft.modelsDirectory,defaultPath)}${button(tr('browse'),'browse',{value:'modelsDirectory'})}</div>
          <div data-cl-override-actions ${state.draft.modelsDirectory?'':'hidden'}><p class="cl-path-warning">${tr('modelsOverrideActive')}</p><div class="cl-actions">${button(tr('useDefaultModels'),'clear-model-override')}${button(tr('convertToAdditional'),'convert-model-override')}</div></div>
        </details>
      </section>
      <section class="cl-model-path-section"><div class="cl-model-path-heading"><h3 title="${esc(tr('additionalModelsHelp'))}">${tr('additionalModels')}</h3>${button(tr('addModelFolder'),'add-model-folder',{disabled:state.picking})}</div>
        ${automatic.length||added.length?`<ul class="cl-model-links">${automatic.map(entry=>modelPathCard(entry,true)).join('')}${added.map(entry=>modelPathCard(entry)).join('')}</ul>`:`<p class="cl-path-empty muted small">${tr('noAdditionalModels')}</p>`}
        <details class="cl-path-advanced" data-cl-details="yaml" ${state.yamlOpen?'open':''}><summary>${tr('advancedModelYaml')}</summary><label class="field"><span>${tr('extraModelPathsConfigs')}</span><textarea rows="3" data-cl-field="extraModelPathsConfigs">${esc(state.draft.extraModelPathsConfigs.join('\n'))}</textarea><small class="muted">${tr('yamlHelp')}</small></label></details>
      </section></details>`;
  }
  function folderSummaryView() {
    const base=modelPathInfo().defaultModelsDirectory||(getEnvironment()?.root?getEnvironment().root.replace(/[\\/]+$/,'')+'/models':''),entries=[{path:base,automatic:true},...automaticConfigs().flatMap(row=>folderNames(row).map(path=>({path,automatic:true}))),...configuredPaths().flatMap(row=>(folderNames(row).length?folderNames(row):[row.path]).map(path=>({path,automatic:false})))].filter(row=>row.path);
    return `<section class="cl-folder-summary"><header><h3>${esc(tr('modelFoldersTitle'))}</h3><button type="button" class="button cl-icon-button" data-cl-action="settings" data-value="paths" title="${esc(tr('manageFolders'))}" aria-label="${esc(tr('manageFolders'))}">${icon('settings-2')||icon('sliders-horizontal')||'⋯'}</button></header><ul>${entries.slice(0,3).map((row,index)=>`<li title="${esc(row.path)}">${icon('folder')}<span><strong>${esc(index===0?tr('defaultModelsDirectory'):tr('linkedModelFolder'))}</strong><code>${esc(row.path)}</code></span></li>`).join('')}</ul>${entries.length>3?`<button type="button" class="cl-text-button" data-cl-action="settings" data-value="paths">${esc(tr('moreFolders',{count:entries.length-3}))}</button>`:''}<button type="button" class="button cl-add-folder" data-cl-action="add-model-folder" ${state.picking||state.busy?'disabled':''}>${icon('plus')}${esc(tr('addModelFolder'))}</button></section>`;
  }
  function optionsView() {
    if(!state.loaded)return `<p class="muted">${tr('loading')}</p>`;
    return `<section class="cl-launch-card"><header class="cl-options-heading"><h3>${esc(tr('configurationTitle'))}</h3><button type="button" class="button cl-icon-button" data-cl-action="settings" data-value="help" title="${esc(tr('optionGuidance'))}" aria-label="${esc(tr('optionGuidance'))}">${icon('circle-info')}</button></header><div class="cl-preset-bar"><label class="field"><span>${tr('preset')}</span><select data-cl-preset>${state.options.presets.map(item=>`<option value="${esc(item.id)}" ${item.id===state.options.selectedPresetId?'selected':''}>${esc(item.builtin?tr('defaults'):item.name)}${item.id===state.options.defaultPresetId?' · '+tr('default'):''}</option>`).join('')}</select></label><label class="cl-start-with-app" title="${esc(tr('startWithAppHint'))}"><input type="checkbox" data-cl-start-with-app ${state.options.startWithApp?'checked':''} ${state.busy?'disabled':''}><span>${esc(tr('startWithApp'))}</span></label></div><div class="cl-option-grid">${optionSelect('memory')}${optionSelect('attention')}${optionSelect('previewMethod')}${optionSelect('manager')}</div><span class="cl-dirty" data-cl-dirty>${dirty()?tr('unsaved'):''}</span>${folderSummaryView()}<div class="cl-settings-links"><button type="button" class="cl-text-button" data-cl-action="settings" data-value="advanced">${icon('sliders-horizontal')}${esc(tr('advancedShort'))}${icon('chevron-right')}</button><button type="button" class="cl-text-button" data-cl-action="settings" data-value="presets">${icon('save')}${esc(tr('presetActions'))}${icon('chevron-right')}</button></div></section>`;
  }
  function settingsView(){
    if(!state.settingsPanel||!state.loaded)return '';
    const panel=state.settingsPanel,preset=selected(),opts=state.options,title={paths:'manageFolders',advanced:'advancedShort',presets:'presetActions',help:'optionGuidance'}[panel];
    const content=panel==='paths'?pathsView().replace(/<details data-cl-details="paths"[^>]*><summary[^>]*>.*?<\/summary>/,'<div class="cl-path-settings">').replace(/<\/details>$/,'</div>'):panel==='presets'?`<div class="cl-preset-save">${textField(tr('presetName'),'presetName',state.presetName)}<div class="cl-actions">${button(tr('saveAs'),'save-as')}${button(tr('update'),'update',{disabled:preset?.builtin})}${button(tr('setDefault'),'set-default',{disabled:preset?.id===opts.defaultPresetId})}${button(tr('delete'),'delete',{disabled:preset?.builtin})}</div><p class="muted small">${esc(tr(preset?.builtin?'builtinHint':'defaultHint'))}</p></div>`:panel==='help'?`<div data-cl-option-help>${optionHelp()}</div><p class="muted small">${tr(!opts.capabilities.known?'unknownCatalog':opts.capabilities.dependencyCheck==='sage-managed-receipt'?'managedCapabilityHelp':'capabilityHelp')}</p>`:`<div class="cl-advanced-grid"><section>${textField(tr('advancedArguments'),'advancedArguments',state.draft.advancedArguments,'--reserve-vram 2')}<p class="muted small">${tr('advancedHelp')}</p><label class="cl-checkbox"><input type="checkbox" data-cl-field="disableSmartMemory" ${state.draft.disableSmartMemory?'checked':''} ${opts.capabilities.flags.includes('--disable-smart-memory')?'':'disabled'}>${tr('smartMemory')}</label></section><section><div class="cl-path-row">${textField(tr('outputDirectory'),'outputDirectory',state.draft.outputDirectory)}${button(tr('browse'),'browse',{value:'outputDirectory'})}</div><div class="cl-path-row">${textField(tr('scriptPath'),'scriptPath',state.scriptPath)}${button(tr('importScript'),'import-script')}</div><p class="muted small">${tr('scriptHelp')}</p></section></div><div class="cl-command-review">${button(tr('preview'),'preview')}${previewView()}</div>`;
    return `<dialog class="cl-settings-dialog" data-cl-settings aria-labelledby="cl-settings-title"><header><h2 id="cl-settings-title">${esc(tr(title))}</h2><button type="button" class="button cl-icon-button" data-cl-action="close-settings" aria-label="${esc(tr('close'))}">${icon('x')||'×'}</button></header><div class="cl-settings-body">${content}</div><footer>${button(tr('close'),'close-settings')}</footer></dialog>`;
  }
  function previewView() {
    if(!state.preview)return '';
    return `<section class="cl-review" aria-label="${tr('review')}"><h3>${tr('review')}</h3><pre>${esc(quote(state.preview.command))}</pre>${(state.preview.warnings||[]).map(warning=>`<p class="muted small">${esc(warning)}</p>`).join('')}<div class="cl-actions">${button(tr('close'),'cancel-preview')}</div></section>`;
  }
  function filteredLogs() { return formatComfyLogEntries(state.snapshot?.logs?.entries||[],esc).filter(row=>(state.stream==='all'||row.stream===state.stream)&&(state.level==='all'||row.level===state.level)&&(!state.filter||row.text.toLowerCase().includes(state.filter.toLowerCase()))); }
  function logLines() {
    const rows=filteredLogs();
    return rows.length?rows.map(row=>{
      return `<div class="cl-log-line cl-log-${esc(row.stream)}${row.level?' cl-level-'+row.level:''}"><time>${esc(new Date(row.at).toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US',{hour12:false}))}</time><span class="cl-log-stream">${esc(launcherLogLabel(row))}</span><span class="cl-log-message">${row.html}${['warning','error'].includes(row.level)&&/custom.nodes?|IMPORT FAILED|No module named/i.test(row.text)?` <a href="#comfy/custom-nodes">${esc(tr('viewNodeWarnings'))}</a>`:''}</span></div>`;
    }).join(''):`<p class="muted">${tr(state.snapshot?.logs?.entries?.length?'noMatches':'noLogs')}</p>`;
  }
  function historyOptions() { return `<option value="">${tr('current')}</option>${(state.snapshot?.history||[]).map(run=>`<option value="${esc(run.id)}" ${state.logRunId===run.id?'selected':''}>${esc(stamp(run.startedAt))} · ${esc(tr(run.state))}${run.presetName?' · '+esc(run.presetName):''}</option>`).join('')}`; }
  function logsView(){
    const logId=state.snapshot?.logs?.runId,url=envId&&logId?'/api/comfy'+route('runtime/log-file')+'?runId='+encodeURIComponent(logId):'',rows=formatComfyLogEntries(state.snapshot?.logs?.entries||[],esc);
    return `<section class="cl-logs"><header class="cl-log-heading"><h2>${esc(tr('outputTitle'))}</h2><div class="cl-level-filters">${['all','warning','error'].map(level=>`<button type="button" data-cl-action="level" data-value="${level}" aria-pressed="${state.level===level}">${esc(tr({all:'all',warning:'warnings',error:'errors'}[level]))}${level==='all'?'':' '+rows.filter(row=>row.level===level).length}</button>`).join('')}</div><div class="cl-actions">${button(tr('copy'),'copy',{disabled:!logId})}<a class="button ${logId?'':'cl-disabled'}" data-cl-download ${url?`href="${esc(url)}" download="comfy-${esc(logId)}.log"`:'aria-disabled="true"'}>${esc(tr('download'))}</a></div></header><div class="cl-startup-summary" data-cl-startup-summary>${startupView()}</div><div class="cl-log-tools"><select data-cl-history aria-label="${esc(tr('history'))}">${historyOptions()}</select><input data-cl-log-filter value="${esc(state.filter)}" placeholder="${esc(tr('filter'))}" aria-label="${esc(tr('filter'))}"><select data-cl-stream aria-label="${esc(tr('stream'))}" title="${esc(tr('stream'))}">${['all','stdout','stderr','system'].map(value=>`<option value="${value}" ${state.stream===value?'selected':''}>${esc(tr(value==='all'?'allStreams':value))}</option>`).join('')}</select><label class="cl-checkbox" title="${esc(tr('follow'))}"><input type="checkbox" data-cl-follow aria-label="${esc(tr('follow'))}" ${state.follow?'checked':''}>${esc(tr('followShort'))}</label><a href="#activity/all?domain=comfy&amp;scope=comfy-runtime" title="${esc(tr('activityHistory'))}">${esc(tr('activityHistory'))}</a></div><div class="cl-log-content" data-cl-log-content tabindex="0" aria-label="${esc(tr('logs'))}">${logLines()}</div><div class="cl-log-path muted small" data-cl-log-path>${esc(state.snapshot?.logs?.path||'')}</div></section>`;
  }
  function render(){if(!getEnvironment()?.id)return `<div data-cl-environment>${renderEnvironment()}</div><p class="muted">${esc(tr('noEnv'))}</p>`;if(launcherIsRemote(getEnvironment()))return `<div class="comfy-launcher-runtime cl-studio-frame cl-remote-frame"><aside class="cl-environments"><div data-cl-environment>${renderEnvironment()}</div></aside><section class="cl-stage"><div data-cl-status>${statusView()}</div><div class="cl-remote-notice"><h3>${esc(tr('remoteTitle'))}</h3><p>${esc(tr('remoteHelp'))}</p><code>${esc(getEnvironment().url)}</code><p>${esc(tr(getEnvironment().hasToken?'remoteTokenSaved':'remoteNoToken'))}</p><div class="cl-actions"><button type="button" class="button" data-comfy="edit-env">${esc(tr('remoteEdit'))}</button><button type="button" class="button" data-comfy="workspace">${esc(tr('workspace'))}</button></div></div></section></div>`;return `<div class="comfy-launcher-runtime cl-studio-frame"><aside class="cl-environments"><div data-cl-environment>${renderEnvironment()}</div></aside><section class="cl-stage"><div data-cl-status>${statusView()}</div><div class="cl-metrics" data-cl-metrics>${metricsView()}</div><div data-cl-runtime-notices>${runtimeNoticesView()}</div><div data-cl-error>${state.error?`<p class="cl-error" role="alert">${esc(state.error)}</p>`:''}</div>${state.notice?`<p class="cl-notice">${esc(state.notice)}</p>`:''}${logsView()}</section><aside class="cl-runtime"><div class="cl-controls-scroll" role="region" aria-label="${esc(tr('options'))}" tabindex="0"><div data-cl-options>${optionsView()}</div><section class="cl-recent-runs" data-cl-recent-runs>${recentRunsView()}</section></div><footer class="cl-configuration-footer" data-cl-configuration-footer>${configurationFooter()}</footer></aside>${settingsView()}</div>`;}
  function fitLayout() {
    const layout=host?.querySelector('.comfy-launcher-runtime');
    if(!layout?.getBoundingClientRect||!layout.style)return;
    const view=host?.ownerDocument?.defaultView||globalThis.window||globalThis;
    const viewport=logicalViewport(view).height;
    if(!viewport)return;
    const height=Math.max(0,Math.floor(viewport-logicalRect(layout,view).top));
    const value=height+'px';
    if(layout.style.getPropertyValue('--cl-available-height')!==value)layout.style.setProperty('--cl-available-height',value);
  }
  function mountSettings(){
    const dialog=host?.querySelector('[data-cl-settings]');if(!dialog)return;
    dialog.showModal?.();dialog.addEventListener('cancel',()=>{state.settingsPanel='';dialog.remove();},{once:true});
  }
  function openSettings(panel){
    closeSettings();state.settingsPanel=panel;host.querySelector('.cl-studio-frame').insertAdjacentHTML('beforeend',settingsView());mountSettings();
  }
  function closeSettings(){const dialog=host?.querySelector('[data-cl-settings]');state.settingsPanel='';dialog?.close?.();dialog?.remove();}
  function paint() {
    if(!host)return;
    const controlsTop=host.querySelector('.cl-controls-scroll')?.scrollTop||0;
    const logsTop=host.querySelector('[data-cl-log-content]')?.scrollTop||0;
    host.innerHTML=render();logSignature='';
    paintConfiguration();
    mountSettings();
    const controls=host.querySelector('.cl-controls-scroll');if(controls)controls.scrollTop=controlsTop;
    const logs=host.querySelector('[data-cl-log-content]');if(logs)logs.scrollTop=logsTop;
    scrollLogs();fitLayout();
  }
  function scrollLogs() { const pane=host?.querySelector('[data-cl-log-content]');if(state.follow&&pane)pane.scrollTop=pane.scrollHeight; }
  function paintLive() {
    if(!host)return;
    const status=host.querySelector('[data-cl-status]');if(status)status.innerHTML=statusView();
    for(const [selector,html]of [['[data-cl-metrics]',metricsView()],['[data-cl-startup-summary]',startupView()],['[data-cl-recent-runs]',recentRunsView()]]){const node=host.querySelector(selector);if(node)node.innerHTML=html;}paintConfiguration();
    const notices=host.querySelector('[data-cl-runtime-notices]');if(notices)notices.innerHTML=runtimeNoticesView();
    const rows=state.snapshot?.logs?.entries||[],sig=[state.snapshot?.logs?.runId,rows.at(-1)?.seq,state.stream,state.level,state.filter].join('|');
    const formatted=formatComfyLogEntries(rows,esc);for(const control of host.querySelectorAll?.('[data-cl-action="level"]')||[]){const level=control.dataset.value;control.textContent=tr({all:'all',warning:'warnings',error:'errors'}[level])+(level==='all'?'':' '+formatted.filter(row=>row.level===level).length);control.setAttribute('aria-pressed',String(state.level===level));}
    if(sig!==logSignature){const pane=host.querySelector('[data-cl-log-content]');if(pane)pane.innerHTML=logLines();const path=host.querySelector('[data-cl-log-path]');if(path)path.textContent=state.snapshot?.logs?.path||'';logSignature=sig;scrollLogs();}
    const history=host.querySelector('[data-cl-history]');if(history&&history!==globalThis.document?.activeElement)history.innerHTML=historyOptions();
    const link=host.querySelector('[data-cl-download]');const logId=state.snapshot?.logs?.runId;if(link){if(logId){link.href='/api/comfy'+route('runtime/log-file')+'?runId='+encodeURIComponent(logId);link.download='comfy-'+logId+'.log';link.classList?.remove('cl-disabled');link.removeAttribute?.('aria-disabled');}else{link.removeAttribute?.('href');link.removeAttribute?.('download');link.classList?.add('cl-disabled');link.setAttribute?.('aria-disabled','true');}}
    const copyButton=host.querySelector('[data-cl-action="copy"]');if(copyButton)copyButton.disabled=!logId;
  }
  function paintSageCapabilities() {
    const attention=host?.querySelector('[data-cl-field="attention"]');
    if(attention){attention.innerHTML=optionRows('attention');attention.value=state.draft.attention;}
    const help=host?.querySelector('[data-cl-option-help]');if(help)help.innerHTML=optionHelp();
  }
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
          state.snapshot=snapshot;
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
      state.snapshot=snapshot;state.logRunId='';logRevision++;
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
  function input(event) {
    const target=event.target,key=target.dataset?.clField;
    if(key){if(['presetName','scriptPath','modelRoot'].includes(key))state[key]=target.value;else if(Object.hasOwn(state.draft,key)){state.draft[key]=key==='disableSmartMemory'?target.checked:key==='extraModelPathsConfigs'?target.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean):target.value;state.preview=null;const preview=host?.querySelector('[data-cl-preview]');if(preview)preview.innerHTML='';const marker=host?.querySelector('[data-cl-dirty]');if(marker)marker.textContent=dirty()?tr('unsaved'):'';if(['memory','previewMethod','advancedArguments'].includes(key)){const help=host?.querySelector('[data-cl-option-help]');if(help)help.innerHTML=optionHelp();}if(key==='modelsDirectory'){const actions=host?.querySelector('[data-cl-override-actions]');if(actions)actions.hidden=!state.draft.modelsDirectory;}}paintConfiguration();return;}
    if(target.matches?.('[data-cl-log-filter]')||Object.hasOwn(target.dataset||{},'clLogFilter')){state.filter=target.value;paintLive();}
  }
  async function click(event) {
    const target=event.target.closest?.('[data-cl-action]');if(!target||target.disabled)return;const action=target.dataset.clAction,value=target.dataset.value;if(launcherIsRemote(getEnvironment()))return;
    if(action==='settings'){openSettings(value);return;}
    if(action==='close-settings'){closeSettings();return;}
    if(action==='level'){state.level=value;for(const row of host?.querySelectorAll?.('[data-cl-action=level]')||[])row.setAttribute('aria-pressed',String(row.dataset.value===value));paintLive();return;}
    if(action==='view-run'){state.logRunId=value;logRevision++;await act(()=>refresh());return;}
    if(action==='reset-draft'){state.draft={...defaults(),...structuredClone(runtime().owned&&runtime().config?runtime().config:selected()?.config||{})};state.preview=null;paint();return;}
    if(action==='cancel-preview'){state.preview=null;paint();return;}
    if(action==='refresh'){await refresh({checkCapabilities:true});return;}
    if(action==='browse'){await selectFolder(value);return;}
    if(action==='add-model-folder'){await selectFolder('modelRoot');return;}
    if(action==='delete'&&!confirm(tr('deleteQuestion')))return;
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
    if(Object.hasOwn(target.dataset||{},'clPreset')){const prior=state.options?.selectedPresetId;if(dirty()&&!confirm(tr('discardQuestion'))){target.value=prior;return;}void act(async()=>setOptions(await api(route('launch-options/presets'),{action:'select',id:target.value})));}
    else if(Object.hasOwn(target.dataset||{},'clStartWithApp')){const value=target.checked;void act(async()=>{await setOptions(await api(route('launch-options/presets'),{action:'startWithApp',value}));toast(tr(value?'startWithAppOn':'startWithAppOff'),{kind:'success'});});}
    else if(Object.hasOwn(target.dataset||{},'clHistory')){state.logRunId=target.value;logRevision++;if(state.busy)void refresh();else void act(()=>refresh());}
    else if(Object.hasOwn(target.dataset||{},'clStream')){state.stream=target.value;paintLive();}
    else if(Object.hasOwn(target.dataset||{},'clFollow')){state.follow=target.checked;scrollLogs();}
    else {input(event);if(target.dataset?.clField==='extraModelPathsConfigs')paint();}
  }
  function unmount(){epoch++;controller?.abort();picker.cancel();layoutObserver?.disconnect();layoutObserver=null;clearInterval(timer);timer=null;host=null;refreshTask=null;runtimeMutation=null;capabilityRefreshRequested=false;}
  function mount(nextHost){unmount();host=nextHost;envId=getEnvironment()?.id||'';Object.assign(state,{loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,preview:null,logRunId:'',notice:'',picking:false,modelRoot:'',overrideOpen:false,yamlOpen:false,settingsPanel:''});controller=new AbortController();const signal=controller.signal;host.addEventListener('click',click,{signal});host.addEventListener('input',input,{signal});host.addEventListener('change',change,{signal});host.addEventListener('toggle',event=>{const kind=event.target.dataset?.clDetails;if(kind==='paths')state.pathsOpen=event.target.open;if(kind==='advanced')state.advancedOpen=event.target.open;if(kind==='yaml')state.yamlOpen=event.target.open;if(kind==='override')state.overrideOpen=event.target.open;},{signal,capture:true});paint();if(globalThis.ResizeObserver){layoutObserver=new ResizeObserver(fitLayout);layoutObserver.observe(host);}globalThis.addEventListener?.('resize',fitLayout,{signal});globalThis.addEventListener?.('awiw:uiscalechange',fitLayout,{signal});void refresh({initial:true});timer=setInterval(()=>{if(host?.isConnected&&!state.busy&&!globalThis.document?.hidden)void refresh();},1200);timer.unref?.();return()=>unmount();}
  function refreshEnvironment(){
    const slot=host?.querySelector('[data-cl-environment]');if(!slot)return;
    const disclosures=new Map([...slot.querySelectorAll('.comfy-registration')].map((row,index)=>[row.dataset.comfyDisclosure||String(index),row.open]));
    slot.innerHTML=renderEnvironment();const metrics=host.querySelector('[data-cl-metrics]');if(metrics)metrics.innerHTML=metricsView();
    slot.querySelectorAll('.comfy-registration').forEach((row,index)=>{const open=disclosures.get(row.dataset.comfyDisclosure||String(index));if(open!==undefined)row.open=open;});
  }
  return {render,mount,unmount,refresh,refreshEnvironment};
}
