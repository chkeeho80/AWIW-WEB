import { t } from './i18n.js';
import { createFolderPicker } from './folder-picker.js';
import './locales/comfy-setup.js';

const tr = (key, values) => t(`comfySetup.${key}`, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const guides = { portable:'https://docs.comfy.org/installation/comfyui_portable_windows', manual:'https://docs.comfy.org/installation/manual_install', review:'https://docs.comfy.org/installation/system_requirements' };
const reasonKeys = { 'windows-gpu':'reasonWindowsGpu', 'apple-silicon':'reasonAppleSilicon', linux:'reasonLinux', 'cpu-only':'reasonCpuOnly', 'unknown-gpu':'reasonUnknownGpu', 'unsupported-platform':'reasonUnsupported' };
const bytes = value => Number.isFinite(value) && value >= 0 ? `${(value / 1024 ** 3).toLocaleString(undefined,{maximumFractionDigits:1})} GiB` : tr('unknown');
const initial = () => ({ mode:'choice',id:'',path:'',name:'',python:'',pythonScope:'',port:'8188',inspection:null,inspectedPath:'',inspectedPython:'',diskPath:'',system:null,busy:'',error:'',open:new Set() });
const safeGuide = (value, method) => {
  try { const url = new URL(value); if(url.protocol === 'https:' && url.hostname === 'docs.comfy.org' && !url.username && !url.password) return url.href; } catch {}
  return guides[method] || guides.review;
};

// Setup is passive until a user asks to inspect a folder or check hardware.
export function createComfySetup({ api, esc = escape, icon = () => '', toast = () => {}, onRegister, onChange = () => {}, chooseFolder, folderPicker } = {}) {
  let state = initial(), generation = 0, pickerSequence = 0, pickerController, boundHost = null, boundSignal = null;
  const picker = folderPicker || createFolderPicker({ esc, icon });
  const pickFolder = chooseFolder || (options => picker.choose(options));
  const changed = () => onChange();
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
    return `<header><h2>${esc(tr('title'))}</h2><p class="muted">${esc(tr('intro'))}</p></header><div class="comfy-setup-choices">${[['existing','existing','existingHelp','folder'],['guide','guide','guideHelp','download']].map(([value,title,help,symbol])=>`<button type="button" class="comfy-setup-choice" data-csetup-action="mode" data-value="${value}">${icon(symbol)}<strong>${esc(tr(title))}</strong><span>${esc(tr(help))}</span></button>`).join('')}</div>`;
  }
  function inspectionView() {
    const info = state.inspection;
    if(!info)return '';
    const paths = info.paths || {}, packages = info.customNodes || {}, launch = info.launch || {};
    const details = `<dl class="comfy-facts">${['models','input','output','user','customNodes'].map(key=>fact(key,paths[key])).join('')}</dl>${paths.extraModelConfigs?.length?`<h4>${esc(tr('extraConfigs'))}</h4><ul>${paths.extraModelConfigs.map(item=>`<li><code>${esc(item.path)}</code></li>`).join('')}</ul><p class="small muted">${esc(tr('configNote'))}</p>`:''}<p>${esc(tr('packages',{total:packages.total ?? 0,disabled:packages.disabled ?? 0}))}</p><ul class="comfy-setup-packages">${(packages.packages || []).map(item=>`<li><span>${esc(item.name)}</span><small>${esc(tr(item.disabled?'disabled':'enabled'))}</small></li>`).join('')}</ul>${packages.truncated?`<p class="small muted">${esc(tr('truncated'))}</p>`:''}${launch.scripts?.length || launch.flags?.length?`<h4>${esc(tr('launchInfo'))}</h4><p class="small muted">${esc(tr('launchNote'))}</p>${launch.flags?.length?`<pre>${esc(launch.flags.join(' '))}</pre>`:''}${(launch.scripts || []).map(script=>`<details><summary>${esc(script.name)}</summary><code>${esc(script.path)}</code><pre>${esc(script.text || '')}</pre></details>`).join('')}`:''}`;
    return `<section class="comfy-setup-inspection"><div class="toolbar"><h3>${esc(tr('analyzed'))}</h3><span class="status-pill">${esc(tr(['portable','venv','manual'].includes(info.installationType)?info.installationType:'unknown'))}</span></div><dl class="comfy-facts">${fact('root',info.root)}${fact('version',info.version)}${fact('python',info.python?.path)}${fact('customNodes',tr('packages',{total:packages.total ?? 0,disabled:packages.disabled ?? 0}))}</dl>${!info.python?.exists?`<p class="comfy-setup-notice" role="status">${esc(tr('pythonMissing'))}</p>`:''}${field('name','name',state.name,'maxlength="160" autocomplete="off"')}<div class="comfy-setup-disclosures">${disclosure('advanced','advanced',`<div class="comfy-setup-advanced">${field('python','python',state.python,'autocomplete="off" spellcheck="false" list="comfy-setup-python-options"')}<datalist id="comfy-setup-python-options">${(info.python?.candidates || []).map(item=>`<option value="${esc(item.path)}">${esc(item.source)}</option>`).join('')}</datalist><p class="small muted">${esc(tr('pythonHelp'))}</p>${button('inspect','analyze')}<div class="comfy-setup-port">${field('port','port',state.port,'type="number" min="1" max="65535" step="1"')}<p class="small muted">${esc(tr('portHelp'))}</p></div></div>`)}${disclosure('details','details',details)}${issuesView(info.issues)}</div><p class="comfy-setup-notice" data-csetup-analysis-warning${fresh()?' hidden':''}>${esc(tr('reanalyze'))}</p><div class="toolbar comfy-setup-register">${button('register',state.busy==='register'?'registering':state.id?'save':'register','',{primary:true,disabled:!canRegister()})}<span class="small muted">${esc(tr('registrationHelp'))}</span></div></section>`;
  }
  function existingView() {
    return `<header><h2>${esc(tr(state.id?'editTitle':'existingTitle'))}</h2><p class="muted">${esc(tr('pathHint'))}</p></header><div class="comfy-setup-path">${field('path','path',state.path,'autocomplete="off" spellcheck="false" placeholder="'+esc(tr('pathPlaceholder'))+'"')}${button('browse','browse','path')}${button('inspect',state.busy==='inspect'?'analyzing':'analyze','',{primary:!state.inspection})}</div>${state.busy==='inspect'?`<p class="small muted" role="status">${esc(tr('analyzing'))}</p>`:''}${inspectionView()}`;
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
  function render() {
    return `<section class="panel comfy-setup" data-comfy-setup aria-busy="${busy()}">${state.mode!=='choice'?`<div class="comfy-setup-back">${button('mode','back','choice')}</div>`:''}${state.error?`<p class="comfy-error" role="alert">${esc(state.error)}</p>`:''}${state.mode==='choice'?choices():state.mode==='guide'?guideView():existingView()}</section>`;
  }
  function updateValidity() {
    const register = boundHost?.querySelector?.('[data-csetup-action="register"]'); if(register)register.disabled=busy() || !canRegister();
    const warning = boundHost?.querySelector?.('[data-csetup-analysis-warning]'); if(warning)warning.hidden=Boolean(fresh());
  }
  function cancelPicker() { pickerSequence++;pickerController?.abort();pickerController=null;picker.cancel(); }
  async function browse(target = 'path') {
    const sequence = ++pickerSequence, token = generation;
    pickerController?.abort();const controller=pickerController=new AbortController();
    state.busy='browse';state.error='';changed();
    try {
      const path=await pickFolder({initialPath:state[target]?.trim() || '',title:tr(target==='diskPath'?'diskPath':'path'),signal:controller.signal});
      if(token!==generation || sequence!==pickerSequence || controller.signal.aborted)return;
      if(typeof path==='string' && path)state[target]=path;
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
  async function action(name,value) {
    if(busy())return;
    state.error='';
    try {
      if(name==='mode') { if(!['choice','existing','guide'].includes(value))return;cancelPicker();state.mode=value;changed(); }
      else if(name==='inspect')await inspect();
      else if(name==='register')await register();
      else if(name==='system')await task('system',async token=>{const system=await api('/setup/system',state.diskPath.trim()?{path:state.diskPath.trim()}:{});if(token===generation)state.system=system;});
      else if(name==='browse')await browse(value==='diskPath'?'diskPath':'path');
      else if(name==='installed') {state.mode='existing';changed();await browse('path');}
    } catch(error) {state.error=error.message || tr('requestFailed');changed();}
  }
  function reset() { generation++;cancelPicker();state=initial(); }
  function setEditing(environment) {
    reset();state.mode='existing';state.id=environment.id || '';state.path=environment.root || '';state.name=environment.name || '';state.python=environment.python || '';state.pythonScope=state.path.trim();
    try { const url=new URL(environment.url);state.port=url.port || (url.protocol==='https:'?'443':'80'); } catch {}
  }
  function bind(host,signal) {
    boundHost=host;boundSignal=signal;
    const options=signal?{signal}:{};
    host.addEventListener('click',event=>{const control=event.target.closest?.('[data-csetup-action]');if(control && !control.disabled)void action(control.dataset.csetupAction,control.dataset.value || '');},options);
    host.addEventListener('input',event=>{if(busy())return;const {csetupField:field}=event.target.dataset || {};if(['path','name','python','port','diskPath'].includes(field)){state[field]=event.target.value;if(field==='python')state.pythonScope=state.path.trim();updateValidity();}},options);
    host.addEventListener('keydown',event=>{if(event.key!=='Enter' || busy())return;const field=event.target.dataset?.csetupField;if(field==='path'){event.preventDefault();void action('inspect','');}},options);
    host.addEventListener('toggle',event=>{const key=event.target.dataset?.csetupOpen;if(key){event.target.open?state.open.add(key):state.open.delete(key);}},{...options,capture:true});
    signal?.addEventListener('abort',()=>{generation++;cancelPicker();state.busy='';boundHost=null;boundSignal=null;},{once:true});
  }
  return {render,bind,reset,setEditing};
}
