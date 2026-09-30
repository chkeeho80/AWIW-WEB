import { t, getLocale } from './i18n.js';
import './locales/comfy-launcher.js';
import { createFolderPicker } from './folder-picker.js';
const tr = (key, values) => t('comfyLauncher.' + key, values);
const defaults = () => ({ memory:'automatic',manager:'disabled',attention:'automatic',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:'' });
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const quote = args => args.map(value => /\s|"/.test(value) ? JSON.stringify(value) : value).join(' ');
const escapeLogHtml = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Process text stays untouched in storage. Only printable text and an allowlist
// of SGR foreground/bold styles reach the UI; terminal links/commands never do.
function readableComfyOutput(value, preserveStyles = false) {
  const sequences = /(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c|$)|(?:\u001b[PX^_]|\u0090|\u0098|\u009e|\u009f)[\s\S]*?(?:\u001b\\|\u009c|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[@-~]?/g;
  return String(value ?? '').replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*$/,'').replace(sequences, token => preserveStyles && /^(?:\u001b\[|\u009b)[\d;]*m$/.test(token) ? token : '')
    .replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009a\u009c-\u009f]/g,'');
}
export function cleanComfyOutput(value) { return readableComfyOutput(value); }
export function classifyComfyOutput(value, stream = '') {
  const text = cleanComfyOutput(value).trim();
  if (!text) return '';
  const explicit=text.match(/\[(error|critical|fatal|warning|warn|info|information|debug|trace|success|done|ok)\]|(?:^|\s)(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\s*[:：]|^(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\b/i);
  if(explicit){
    const label=(explicit[1]||explicit[2]||explicit[3]).toLowerCase();
    return ({error:'error',critical:'error',fatal:'error',warning:'warning',warn:'warning',info:'info',information:'info',debug:'debug',trace:'debug',success:'success',done:'success',ok:'success'})[label];
  }
  if(/(?:^|\s|\])ℹ(?:️)?/.test(text))return 'info';
  if (/\[(?:error|critical|fatal)\]|^(?:error|critical|fatal)\b|\b(?:error|critical|fatal)\s*[:：]|\b(?:[A-Z][A-Za-z]*(?:Error|Exception)|Traceback)\s*[:(]|\(IMPORT FAILED\)|\b(?:failed to|cannot|could not)\s+(?:import|load|start|initialize|connect)\b|\bexited with code\s+[1-9]\d*\b|^(?:오류|실패)\s*[:：]/i.test(text)) return 'error';
  if (/\[(?:warn|warning)\]|\b(?:warning|warn)\s*[:：]|^(?:warning|warn)\b|\b(?:\w*DeprecationWarning|\w*FutureWarning)\b|\b(?:is|are|has been|will be)\s+deprecated\b|^(?:경고)\s*[:：]/i.test(text)) return 'warning';
  if (/\[(?:debug|trace)\]|^(?:DEBUG|TRACE)\s*[:：]/i.test(text)) return 'debug';
  if (/\[(?:info|information)\]|^INFO\b|(?:^|\s|\])ℹ(?:️)?/i.test(text)) return 'info';
  if (/\[(?:done|success|ok)\]|\bsuccessfully\b|\b(?:startup tasks|security scan|installation|download)\b.*\bcompleted\b|\b(?:server (?:is )?ready|prompt executed in|to see the gui go to|exited with code 0)\b|^(?:완료|성공)\s*[:：]/i.test(text)) return 'success';
  return stream === 'system' ? 'info' : '';
}
export function formatComfyLogLines(value, escapeHtml = escapeLogHtml) {
  const source = readableComfyOutput(value, true), rows = [{text:'',html:''}];
  const colors = ['', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', ''];
  let color = '', bold = false, offset = 0;
  const append = text => {
    const parts = text.split('\n');
    for (let i=0;i<parts.length;i++) {
      if (i) rows.push({text:'',html:''});
      const part=parts[i], row=rows.at(-1), classes=[color?'cl-ansi-'+color:'',bold?'cl-ansi-bold':''].filter(Boolean).join(' ');
      row.text+=part;
      row.html+=part ? classes?`<span class="${classes}">${escapeHtml(part)}</span>`:escapeHtml(part) : '';
    }
  };
  for (const match of source.matchAll(/(?:\u001b\[|\u009b)([\d;]*)m/g)) {
    append(source.slice(offset,match.index));offset=match.index+match[0].length;
    const codes=match[1]?match[1].split(';').map(Number):[0];
    for(let i=0;i<codes.length;i++) {
      const code=codes[i];
      if(code===0){color='';bold=false;}
      else if(code===1)bold=true;
      else if(code===22)bold=false;
      else if(code===39)color='';
      else if(code>=30&&code<=37)color=colors[code-30];
      else if(code>=90&&code<=97)color=code===90?'muted':colors[code-90];
      else if(code===38||code===48){
        // Consume the entire extended color so RGB values cannot become SGR commands.
        const mode=codes[++i];
        if(mode===5){const index=codes[++i];if(code===38)color=index===8?'muted':index>=0&&index<16?colors[index%8]:'';}
        else if(mode===2){i+=3;if(code===38)color='';}
      }
    }
  }
  append(source.slice(offset));
  return rows;
}
export function formatComfyLogEntries(entries, escapeHtml = escapeLogHtml) {
  const groups=[], streams=new Map();
  for(const [index,entry] of entries.entries()) {
    let group=streams.get(entry.stream);
    // stdout/stderr entries are arbitrary pipe chunks, not complete lines.
    // System events are separate messages even when they have no final newline.
    if(!group||entry.stream==='system') {
      group={stream:entry.stream,text:'',parts:[]};groups.push(group);
      if(entry.stream!=='system')streams.set(entry.stream,group);
    }
    group.parts.push({entry,index,start:group.text.length});group.text+=entry.text;
  }
  return groups.flatMap(group=>{
    const starts=[0,...Array.from(group.text.matchAll(/\r\n?|\n/g),match=>match.index+match[0].length)];
    let part=0;
    return formatComfyLogLines(group.text,escapeHtml).flatMap((line,index,lines)=>{
      if(index===lines.length-1&&!line.text&&index>0)return [];
      const offset=starts[index]||0;
      while(part+1<group.parts.length&&group.parts[part+1].start<=offset)part++;
      return [{...group.parts[part].entry,...line,level:classifyComfyOutput(line.text,group.stream),order:group.parts[part].index}];
    });
  }).sort((a,b)=>a.order-b.order).map(({order,...row})=>row);
}
export function createComfyLauncher({ api, esc: escapeHtml, icon = () => '', toast = () => {}, onChange = () => {}, getEnvironment = () => null, confirm = message => globalThis.confirm(message), clipboard = value => navigator.clipboard.writeText(value), chooseFolder, folderPicker } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const state = { loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,pathsOpen:false,advancedOpen:false,yamlOpen:false,overrideOpen:false,presetName:'',preview:null,previewAction:'start',scriptPath:'',modelRoot:'',notice:'',logRunId:'',stream:'all',filter:'',follow:true,picking:false };
  let host, controller, timer, epoch=0, polling=false, envId='', logSignature='', layoutObserver;
  const picker=folderPicker||createFolderPicker({esc,icon});
  const pickFolder=chooseFolder||((options)=>picker.choose(options));
  const route = action => `/environments/${encodeURIComponent(envId)}/${action}`;
  const selected = () => state.options?.presets?.find(item=>item.id===state.options.selectedPresetId);
  const dirty = () => !equal(state.draft,selected()?.config || defaults());
  const runtime = () => state.snapshot?.runtime || {state:'stopped',owned:false};
  const button = (label, action, {primary=false,disabled=false,value=''}={}) => `<button type="button" class="button ${primary?'primary':''}" data-cl-action="${action}" data-value="${esc(value)}" ${disabled||state.busy?'disabled':''}>${esc(label)}</button>`;
  const textField = (label,key,value,placeholder='') => `<label class="field"><span>${esc(label)}</span><input data-cl-field="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`;
  const stamp = value => value ? new Date(value).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : '';
  function statusView() {
    const r=runtime();
    return `<div class="cl-runtime-heading"><div><h2>${tr('title')}</h2><div class="cl-status"><span class="status-pill ${r.state==='running'?'success':''}">${esc(state.loaded?tr(r.state||'stopped'):tr('loading'))}</span>${r.pid?`<span class="muted small">PID ${r.pid}</span>`:''}${r.state==='failed'&&r.exitCode!=null?`<span class="muted small">${tr('exitCode')}: ${esc(r.exitCode)}</span>`:''}</div></div><div class="cl-actions">${r.owned?button(tr('restart'),'review-restart',{disabled:r.state==='stopping'})+button(tr('stop'),'stop',{disabled:r.state==='stopping'}):button(tr(dirty()?'startOnce':'start'),'review-start',{primary:true,disabled:!state.loaded})}${button(tr('refresh'),'refresh')}</div></div>${r.state==='starting-slow'?`<p class="cl-notice">${tr('slowHelp')}</p>`:''}${r.error?`<p class="cl-error" role="status">${esc(r.error)}</p>`:''}${r.logError?`<p class="cl-error">${tr('logError')}: ${esc(r.logError)}</p>`:''}`;
  }
  function optionSelect(field) {
    const fallback={memory:['automatic','normal_vram','high_vram','conserve_vram','no_vram','cpu','gpu_only'],manager:['disabled','enabled','background','legacy'],attention:['automatic','sage','flash','pytorch','split','quad','ck']};
    const entries=state.options?.capabilities?.[field] || fallback[field].map(id=>({id,available:id==='automatic'||id==='disabled'}));
    return `<label class="field"><span>${tr(field)}</span><select data-cl-field="${field}">${entries.map(item=>`<option value="${item.id}" ${state.draft[field]===item.id?'selected':''} ${item.available?'':'disabled'}>${esc(tr(item.id))}${item.available?'':' · '+esc(tr('unsupported'))}</option>`).join('')}</select></label>`;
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
    return `<details data-cl-details="paths" ${state.pathsOpen?'open':''}><summary>${tr('paths')}</summary>
      <div class="cl-path-row">${textField(tr('outputDirectory'),'outputDirectory',state.draft.outputDirectory)}${button(tr('browse'),'browse',{value:'outputDirectory'})}</div>
      <section class="cl-model-path-section"><h3>${tr('defaultModelsDirectory')}</h3><div class="cl-default-model-path">${esc(defaultPath||tr('installationDefault'))}</div>
        <details class="cl-path-advanced" data-cl-details="override" ${state.overrideOpen||state.draft.modelsDirectory?'open':''}><summary>${tr('overrideModelsDirectory')}</summary><p class="muted small">${tr('modelsOverrideHelp')}</p><div class="cl-path-row">${textField(tr('modelsDirectory'),'modelsDirectory',state.draft.modelsDirectory,defaultPath)}${button(tr('browse'),'browse',{value:'modelsDirectory'})}</div>
          <div data-cl-override-actions ${state.draft.modelsDirectory?'':'hidden'}><p class="cl-path-warning">${tr('modelsOverrideActive')}</p><div class="cl-actions">${button(tr('useDefaultModels'),'clear-model-override')}${button(tr('convertToAdditional'),'convert-model-override')}</div></div>
        </details>
      </section>
      <section class="cl-model-path-section"><div class="cl-model-path-heading"><h3>${tr('additionalModels')}</h3>${button(tr('addModelFolder'),'add-model-folder',{disabled:state.picking})}</div><p class="muted small">${tr('additionalModelsHelp')}</p>
        ${automatic.length||added.length?`<ul class="cl-model-links">${automatic.map(entry=>modelPathCard(entry,true)).join('')}${added.map(entry=>modelPathCard(entry)).join('')}</ul>`:`<p class="cl-path-empty muted small">${tr('noAdditionalModels')}</p>`}
        <p class="muted small">${tr('modelPathsPending')}</p>
        <details class="cl-path-advanced" data-cl-details="yaml" ${state.yamlOpen?'open':''}><summary>${tr('advancedModelYaml')}</summary><label class="field"><span>${tr('extraModelPathsConfigs')}</span><textarea rows="3" data-cl-field="extraModelPathsConfigs">${esc(state.draft.extraModelPathsConfigs.join('\n'))}</textarea><small class="muted">${tr('yamlHelp')}</small></label></details>
      </section></details>`;
  }
  function optionsView() {
    if(!state.loaded)return `<p class="muted">${tr('loading')}</p>`;
    const opts=state.options,preset=selected();
    return `<div class="cl-preset-bar"><label class="field"><span>${tr('preset')}</span><select data-cl-preset>${opts.presets.map(item=>`<option value="${esc(item.id)}" ${item.id===opts.selectedPresetId?'selected':''}>${esc(item.builtin?tr('defaults'):item.name)}${item.id===opts.defaultPresetId?' · '+tr('default'):''}</option>`).join('')}</select></label><span class="cl-dirty muted small" data-cl-dirty>${dirty()?tr('unsaved'):''}</span></div><div class="cl-options"><p class="muted small">${tr(state.options.capabilities.known?'capabilityHelp':'unknownCatalog')}</p><div class="cl-option-grid">${optionSelect('memory')}${optionSelect('manager')}${optionSelect('attention')}</div><label class="cl-checkbox"><input type="checkbox" data-cl-field="disableSmartMemory" ${state.draft.disableSmartMemory?'checked':''} ${opts.capabilities.flags.includes('--disable-smart-memory')?'':'disabled'}>${tr('smartMemory')}</label>${pathsView()}<details data-cl-details="advanced" ${state.advancedOpen?'open':''}><summary>${tr('advanced')}</summary>${textField(tr('advancedArguments'),'advancedArguments',state.draft.advancedArguments,'--preview-method auto')}<p class="muted small">${tr('advancedHelp')}</p><div class="cl-path-row">${textField(tr('scriptPath'),'scriptPath',state.scriptPath)}${button(tr('importScript'),'import-script')}</div><p class="muted small">${tr('scriptHelp')}</p></details><div class="cl-preset-save">${textField(tr('presetName'),'presetName',state.presetName)}<div class="cl-actions">${button(tr('saveAs'),'save-as')}${button(tr('update'),'update',{disabled:preset?.builtin})}${button(tr('setDefault'),'set-default',{disabled:preset?.id===opts.defaultPresetId})}${button(tr('delete'),'delete',{disabled:preset?.builtin})}</div></div><p class="muted small">${tr(preset?.builtin?'builtinHint':'defaultHint')}</p><div class="cl-actions">${button(tr('preview'),'preview')}${runtime().owned?button(tr('applyRestart'),'review-restart',{primary:true}):button(tr('startOnce'),'review-start',{primary:true})}</div></div>`;
  }
  function previewView() {
    if(!state.preview)return '';
    return `<section class="cl-review" aria-label="${tr('review')}"><h3>${tr('review')}</h3><pre>${esc(quote(state.preview.command))}</pre>${(state.preview.warnings||[]).map(warning=>`<p class="muted small">${esc(warning)}</p>`).join('')}<div class="cl-actions">${state.previewAction==='preview'?'':button(tr(state.previewAction==='restart'?'confirmRestart':'confirmStart'),'confirm-launch',{primary:true})}${button(tr('cancel'),'cancel-preview')}</div></section>`;
  }
  function filteredLogs() { return formatComfyLogEntries(state.snapshot?.logs?.entries||[],esc).filter(row=>(state.stream==='all'||row.stream===state.stream)&&(!state.filter||row.text.toLowerCase().includes(state.filter.toLowerCase()))); }
  function logLines() {
    const rows=filteredLogs();
    return rows.length?rows.map(row=>{
      return `<div class="cl-log-line cl-log-${esc(row.stream)}${row.level?' cl-level-'+row.level:''}"><time>${esc(new Date(row.at).toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US',{hour12:false}))}</time><span class="cl-log-stream">${esc(row.stream)}</span><span class="cl-log-message">${row.html}</span></div>`;
    }).join(''):`<p class="muted">${tr(state.snapshot?.logs?.entries?.length?'noMatches':'noLogs')}</p>`;
  }
  function historyOptions() { return `<option value="">${tr('current')}</option>${(state.snapshot?.history||[]).map(run=>`<option value="${esc(run.id)}" ${state.logRunId===run.id?'selected':''}>${esc(stamp(run.startedAt))} · ${esc(tr(run.state))}${run.presetName?' · '+esc(run.presetName):''}</option>`).join('')}`; }
  function logsView() {
    const logId=state.snapshot?.logs?.runId, url=envId&&logId?'/api/comfy'+route('runtime/log-file')+'?runId='+encodeURIComponent(logId):'';
    return `<section class="panel cl-logs"><div class="cl-runtime-heading"><div><h2>${tr('logs')}</h2><p class="muted small cl-logs-help">${tr('logsHelp')}</p></div><div class="cl-actions"><a class="button" href="#activity/all?domain=comfy&amp;scope=comfy-runtime">${tr('activityHistory')}</a>${button(tr('copy'),'copy',{disabled:!logId})}<a class="button ${logId?'':'cl-disabled'}" data-cl-download ${url?`href="${esc(url)}" download="comfy-${esc(logId)}.log"`:'aria-disabled="true"'}>${tr('download')}</a></div></div><div class="cl-log-tools"><label class="field"><span>${tr('history')}</span><select data-cl-history>${historyOptions()}</select></label><label class="field"><span>${tr('filter')}</span><input data-cl-log-filter value="${esc(state.filter)}" placeholder="${tr('filter')}"></label><select data-cl-stream aria-label="${tr('all')}">${['all','stdout','stderr','system'].map(value=>`<option value="${value}" ${state.stream===value?'selected':''}>${tr(value)}</option>`).join('')}</select><label class="cl-checkbox"><input type="checkbox" data-cl-follow ${state.follow?'checked':''}>${tr('follow')}</label></div><div class="cl-log-content" data-cl-log-content tabindex="0" aria-label="${tr('logs')}">${logLines()}</div><div class="cl-log-path muted small" data-cl-log-path>${esc(state.snapshot?.logs?.path||'')}</div></section>`;
  }
  function render() {
    if(!getEnvironment()?.id)return `<p class="muted">${tr('noEnv')}</p>`;
    return `<div class="comfy-launcher-runtime"><section class="panel cl-runtime"><div data-cl-status>${statusView()}</div><div class="cl-controls-scroll" role="region" aria-label="${esc(tr('options'))}" tabindex="0"><div data-cl-error>${state.error?`<p class="cl-error" role="alert">${esc(state.error)}</p>`:''}</div>${state.notice?`<p class="cl-notice">${esc(state.notice)}</p>`:''}<div data-cl-options>${optionsView()}</div><div data-cl-preview>${previewView()}</div></div></section>${logsView()}</div>`;
  }
  function fitLayout() {
    const layout=host?.querySelector('.comfy-launcher-runtime');
    if(!layout?.getBoundingClientRect||!layout.style)return;
    const viewport=globalThis.visualViewport?.height||globalThis.innerHeight;
    if(!Number.isFinite(viewport))return;
    const height=Math.max(340,Math.floor(viewport-layout.getBoundingClientRect().top-24));
    const value=height+'px';
    if(layout.style.getPropertyValue('--cl-available-height')!==value)layout.style.setProperty('--cl-available-height',value);
  }
  function paint() {
    if(!host)return;
    const controlsTop=host.querySelector('.cl-controls-scroll')?.scrollTop||0;
    const logsTop=host.querySelector('[data-cl-log-content]')?.scrollTop||0;
    host.innerHTML=render();logSignature='';
    const controls=host.querySelector('.cl-controls-scroll');if(controls)controls.scrollTop=controlsTop;
    const logs=host.querySelector('[data-cl-log-content]');if(logs)logs.scrollTop=logsTop;
    scrollLogs();fitLayout();
  }
  function scrollLogs() { const pane=host?.querySelector('[data-cl-log-content]');if(state.follow&&pane)pane.scrollTop=pane.scrollHeight; }
  function paintLive() {
    if(!host)return;
    const status=host.querySelector('[data-cl-status]');if(status)status.innerHTML=statusView();
    const rows=state.snapshot?.logs?.entries||[],sig=[state.snapshot?.logs?.runId,rows.at(-1)?.seq,state.stream,state.filter].join('|');
    if(sig!==logSignature){const pane=host.querySelector('[data-cl-log-content]');if(pane)pane.innerHTML=logLines();const path=host.querySelector('[data-cl-log-path]');if(path)path.textContent=state.snapshot?.logs?.path||'';logSignature=sig;scrollLogs();}
    const history=host.querySelector('[data-cl-history]');if(history&&history!==globalThis.document?.activeElement)history.innerHTML=historyOptions();
    const link=host.querySelector('[data-cl-download]');const logId=state.snapshot?.logs?.runId;if(link&&logId){link.href='/api/comfy'+route('runtime/log-file')+'?runId='+encodeURIComponent(logId);link.download='comfy-'+logId+'.log';link.classList?.remove('cl-disabled');link.removeAttribute?.('aria-disabled');}
    const copyButton=host.querySelector('[data-cl-action="copy"]');if(copyButton)copyButton.disabled=!logId;
  }
  async function refresh({initial=false}={}) {
    const generation=epoch,id=envId;if(!id||polling)return;polling=true;
    try {
      const snapshot=await api(route('runtime')+(state.logRunId?'?runId='+encodeURIComponent(state.logRunId):''));
      const options=initial?await api(route('launch-options')):null;if(generation!==epoch)return;
      const previousState=state.snapshot?.runtime?.state;
      state.snapshot=snapshot;
      if(options){state.options=options;state.draft=structuredClone(options.config);state.presetName=selected()?.builtin?'':selected()?.name||'';state.loaded=true;}
      if(initial)paint();else paintLive();
      if(previousState!==snapshot.runtime?.state)onChange({kind:'runtime',runtime:runtime()});
    } catch(error){if(generation===epoch&&error.name!=='AbortError'){state.error=error.message;const panel=host?.querySelector('[data-cl-error]');if(panel)panel.innerHTML=`<p class="cl-error" role="alert">${esc(error.message)}</p>`;}}finally{if(generation===epoch)polling=false;}
  }
  async function act(task) {if(state.busy)return;const generation=epoch;state.busy=true;state.error='';paint();try{await task();}catch(error){if(generation===epoch&&error.name!=='AbortError')state.error=error.message||tr('error');}finally{if(generation===epoch){state.busy=false;paint();}}}
  async function setOptions(result){state.options=result;state.draft=structuredClone(result.config);state.presetName=selected()?.builtin?'':selected()?.name||'';state.preview=null;}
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
    if(key){if(['presetName','scriptPath','modelRoot'].includes(key))state[key]=target.value;else if(Object.hasOwn(state.draft,key)){state.draft[key]=key==='disableSmartMemory'?target.checked:key==='extraModelPathsConfigs'?target.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean):target.value;state.preview=null;const preview=host?.querySelector('[data-cl-preview]');if(preview)preview.innerHTML='';const marker=host?.querySelector('[data-cl-dirty]');if(marker)marker.textContent=dirty()?tr('unsaved'):'';if(key==='modelsDirectory'){const actions=host?.querySelector('[data-cl-override-actions]');if(actions)actions.hidden=!state.draft.modelsDirectory;}}return;}
    if(target.matches?.('[data-cl-log-filter]')||Object.hasOwn(target.dataset||{},'clLogFilter')){state.filter=target.value;paintLive();}
  }
  async function click(event) {
    const target=event.target.closest?.('[data-cl-action]');if(!target||target.disabled)return;const action=target.dataset.clAction,value=target.dataset.value;
    if(action==='cancel-preview'){state.preview=null;paint();return;}
    if(action==='browse'){await selectFolder(value);return;}
    if(action==='add-model-folder'){await selectFolder('modelRoot');return;}
    if(action==='delete'&&!confirm(tr('deleteQuestion')))return;
    await act(async()=>{
      if(action==='refresh')await refresh({initial:!state.loaded});
      else if(['review-start','review-restart','preview'].includes(action)){state.previewAction=action==='preview'?'preview':action==='review-restart'?'restart':'start';state.preview=await api(route('launch-options/preview'),{config:state.draft});}
      else if(action==='confirm-launch'){if(!state.preview)return;state.snapshot=await api(route('runtime/'+state.previewAction),{config:state.preview.config,presetId:state.options.selectedPresetId});state.preview=null;state.logRunId='';onChange({kind:'runtime',runtime:runtime()});}
      else if(action==='stop'){state.snapshot=await api(route('runtime/stop'),{});state.logRunId='';onChange({kind:'runtime',runtime:runtime()});}
      else if(['save-as','update','set-default','delete'].includes(action)){await setOptions(await api(route('launch-options/presets'),{action:action==='set-default'?'default':action==='delete'?'delete':'save',...(action!=='save-as'?{id:state.options.selectedPresetId}:{}),name:state.presetName,config:state.draft}));toast(tr('saved'));}
      else if(action==='convert-model-override')await addModelFolder(state.draft.modelsDirectory,{convertOverride:true});
      else if(action==='clear-model-override'){state.draft.modelsDirectory='';state.overrideOpen=false;state.preview=null;state.notice=tr('defaultModelsRestored');}
      else if(action==='remove-model-folder'){state.draft.extraModelPathsConfigs=state.draft.extraModelPathsConfigs.filter(path=>pathKey(path)!==pathKey(value));state.preview=null;state.notice=tr('modelFolderUnlinked');}
      else if(action==='import-script'){const result=await api(route('launch-options/import-script'),{path:state.scriptPath});state.draft=result.config;state.preview=result;state.previewAction='preview';state.notice=tr('imported');}
      else if(action==='copy'){await clipboard(filteredLogs().map(row=>`[${row.at}] [${row.stream}] ${row.text}`).join('\n'));toast(tr('copied'));}

    });
  }
  function change(event) {
    const target=event.target;
    if(Object.hasOwn(target.dataset||{},'clPreset')){const prior=state.options?.selectedPresetId;if(dirty()&&!confirm(tr('discardQuestion'))){target.value=prior;return;}void act(async()=>setOptions(await api(route('launch-options/presets'),{action:'select',id:target.value})));}
    else if(Object.hasOwn(target.dataset||{},'clHistory')){state.logRunId=target.value;void act(()=>refresh());}
    else if(Object.hasOwn(target.dataset||{},'clStream')){state.stream=target.value;paintLive();}
    else if(Object.hasOwn(target.dataset||{},'clFollow')){state.follow=target.checked;scrollLogs();}
    else {input(event);if(target.dataset?.clField==='extraModelPathsConfigs')paint();}
  }
  function unmount(){epoch++;controller?.abort();picker.cancel();layoutObserver?.disconnect();layoutObserver=null;clearInterval(timer);timer=null;host=null;polling=false;}
  function mount(nextHost){unmount();host=nextHost;envId=getEnvironment()?.id||'';Object.assign(state,{loaded:false,busy:false,error:'',options:null,draft:defaults(),snapshot:null,preview:null,logRunId:'',notice:'',picking:false,modelRoot:'',overrideOpen:false,yamlOpen:false});controller=new AbortController();const signal=controller.signal;host.addEventListener('click',click,{signal});host.addEventListener('input',input,{signal});host.addEventListener('change',change,{signal});host.addEventListener('toggle',event=>{const kind=event.target.dataset?.clDetails;if(kind==='paths')state.pathsOpen=event.target.open;if(kind==='advanced')state.advancedOpen=event.target.open;if(kind==='yaml')state.yamlOpen=event.target.open;if(kind==='override')state.overrideOpen=event.target.open;},{signal,capture:true});paint();if(globalThis.ResizeObserver){layoutObserver=new ResizeObserver(fitLayout);layoutObserver.observe(host);}globalThis.addEventListener?.('resize',fitLayout,{signal});void refresh({initial:true});timer=setInterval(()=>{if(host?.isConnected&&!state.busy&&!globalThis.document?.hidden)void refresh();},1200);timer.unref?.();return()=>unmount();}
  return {render,mount,unmount,refresh};
}
