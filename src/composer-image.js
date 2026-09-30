import { t } from './i18n.js';
import './locales/composer-image.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from './composer-lora-assets.js';
import { cleanupPrompt } from './prompt-cleanup.js';
import { hasPromptTrigger, insertPromptTriggers, relativeOutputFolder } from './composer-prompt-tools.js';
import { createFolderPicker } from './folder-picker.js';
import { createImageEditor } from './image-editor.js';
import { patchAssetWorkspace } from './asset-dom.js';

const STORAGE = 'awiw.composer.image.v1';
const tr = (key, values) => t('composerImage.' + key, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));
const defaults = () => ({recipeId:'', prompt:'', negativePrompt:'', width:1024, height:1024, modelName:'', vaeName:'', generation:{seed:0,steps:8,cfg:1,sampler:'euler',scheduler:'simple'}, loras:[], output:{format:'png',quality:95,pngCompression:4,embedWorkflow:true,subfolder:''}, includeRefiner:false,refiner:{mode:'polish',strength:0.55},includeUpscale:false,upscale:{target:'4k'}});
export function restoreImageDraft(value) {
  const base = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  for (const key of ['recipeId','prompt','negativePrompt','modelName','vaeName']) if (typeof value[key] === 'string') base[key] = value[key].slice(0, key.includes('rompt') ? 262144 : 1024);
  for (const key of ['width','height']) if (Number.isInteger(value[key])) base[key] = value[key];
  for (const key of ['includeRefiner','includeUpscale']) if (typeof value[key] === 'boolean') base[key] = value[key];
  for (const group of ['generation','output','refiner','upscale']) if (value[group] && typeof value[group] === 'object') for (const key of Object.keys(base[group])) if (typeof value[group][key] === typeof base[group][key]) base[group][key] = value[group][key];
  if (Array.isArray(value.loras)) base.loras=value.loras.filter(row=>row&&typeof row.name==='string').slice(0,64).map(row=>({name:row.name,strengthModel:Number.isFinite(row.strengthModel)?row.strengthModel:1,strengthClip:Number.isFinite(row.strengthClip)?row.strengthClip:1}));
  return base;
}

export function createImageComposer({escapeHtml,icon=()=>'',toast=()=>{},navigate=()=>{},openWorkflow=()=>{},openVideo,fetcher=(...args)=>fetch(...args),storage,pollMs=1800,folderPicker}={}) {
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  const esc=escapeHtml||(value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  let saved;try{saved=JSON.parse(storage?.getItem(STORAGE)||'null');}catch{}
  const picker=folderPicker||createFolderPicker({esc,icon});
  let cleanupUndo=null,cleanupNewlines=['keep','comma','space'].includes(saved?.cleanupNewlines)?saved.cleanupNewlines:'keep';
  const loraLabels=Object.fromEntries(Object.entries(saved?.loraLabels||{}).filter(([key,value])=>key.length<1400&&typeof value==='string').slice(-256));
  const state={draft:restoreImageDraft(saved?.draft),random:saved?.random!==false,environmentId:saved?.environmentId||'',environments:[],catalog:null,loading:true,starting:false,submitting:false,uncertain:false,error:'',historyError:'',storageError:typeof storage?.setItem!=='function',jobs:[],selectedId:'',selected:null,file:0,canceling:false};
  let loraViewPreference=typeof saved?.loraAdvanced==='boolean'?saved.loraAdvanced:null;
  state.loraAdvanced=loraViewPreference??state.draft.loras.some(row=>row.strengthModel!==row.strengthClip);
  let host,epoch=0,controller,timer,polling=false,checking=false,resultHtml='',loraHydrating=false;
  let pendingImage=null,editorVisible=false,editorStarted=false;
  const editor=createImageEditor({fetcher,escapeHtml:esc,navigate,onBack:()=>{editorVisible=false;paintEditorMode();paintConnection();}});
  function paintEditorMode(){if(!host)return;host.querySelector('[data-ci-create]').hidden=editorVisible;host.querySelector('[data-ci-editor]').hidden=!editorVisible;}
  function beginImageEdit(value){
    const environmentId=value?.environmentId||state.environmentId;
    if(!host){pendingImage=value;return;}
    pendingImage=environmentId?null:value;editorVisible=true;editorStarted=true;paintEditorMode();
    const request=value.assetId?{assetId:value.assetId}:value.sourceId?{sourceId:value.sourceId}:{promptId:value.promptId,fileIndex:value.fileIndex};
    void editor.open({environmentId,request});
  }
  const loraPresentations=new Map(),loraAttempted=new Set();
  const loraKey=name=>state.environmentId+'|'+String(name).replaceAll('\\','/');
  const loraPicker=createComposerLoraPicker({escapeHtml:esc,fetcher,getSelectedNames:()=>state.draft.loras.map(row=>row.name),onAdd:row=>{
    const key=name=>String(name).replaceAll('\\','/').toLowerCase();
    if(state.draft.loras.some(item=>key(item.name)===key(row.name)))return;
    if(state.draft.loras.length>=64)throw new Error(tr('loraLimit'));
    if(typeof row.displayName==='string'&&row.displayName.trim())loraLabels[state.environmentId+'|'+key(row.name)]=row.displayName.slice(0,500);
    if(row.modelId&&row.displayName){loraPresentations.set(loraKey(row.name),{modelId:row.modelId,displayName:row.displayName,previewUrl:safeComposerLoraPreviewUrl(row.previewUrl),version:row.version,base:row.base,triggerWords:row.triggerWords||[]});loraAttempted.add(loraKey(row.name));}
    state.draft.loras.push({name:row.name,strengthModel:row.strengthModel??1,strengthClip:row.strengthClip??1});
    persist();paintForm();hydrateLoras();
  }});
  const environment=()=>state.environments.find(item=>item.id===state.environmentId);
  const recipe=()=>state.catalog?.recipes?.find(item=>item.id===state.draft.recipeId);
  const path=suffix=>`/environments/${encodeURIComponent(state.environmentId)}${suffix}`;
  const api=async(route,body)=>{
    const own=epoch;
    const response=await fetcher('/api/comfy'+route,{signal:controller?.signal,method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('Image workspace changed.','AbortError');
    if(!response.ok)throw Object.assign(new Error(data.error?.message||tr('connectionError')),{statusCode:response.status,details:data.error?.details});
    return data;
  };
  function persist(){
    if(typeof storage?.setItem!=='function')state.storageError=true;
    else try{storage.setItem(STORAGE,JSON.stringify({draft:state.draft,random:state.random,environmentId:state.environmentId,loraLabels,cleanupNewlines,...(loraViewPreference===null?{}:{loraAdvanced:loraViewPreference})}));state.storageError=false;}catch{state.storageError=true;}
    const status=host?.querySelector('.ci-submit small'),message=tr(state.storageError?'storageError':'local');
    if(status&&status.textContent!==message){status.setAttribute('role','status');status.textContent=message;}
  }
  const button=(action,label,options={})=>`<button type="button" class="button ${options.primary?'primary':''}" data-ci-action="${action}" ${options.value!==undefined?`data-value="${esc(options.value)}"`:''} ${options.disabled?'disabled':''}>${esc(label)}</button>`;
  const selectOptions=(values,selected,empty)=>`${selected&&!(values||[]).includes(selected)?`<option value="${esc(selected)}" selected disabled>${esc(selected)} · ${tr('missing')}</option>`:''}${empty!==undefined?`<option value="">${esc(empty)}</option>`:''}${(values||[]).map(value=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(value)}</option>`).join('')}`;
  const number=(key,label,value,min,max,step=1)=>`<label class="field"><span>${esc(label)}</span><input type="number" data-ci-field="${key}" value="${esc(value)}" min="${min}" max="${max}" step="${step}" required></label>`;
  const choice=(key,label,values,value,empty)=>`<label class="field"><span>${esc(label)}</span><select data-ci-field="${key}" ${key==='modelName'?'required':''}>${selectOptions(values,value,empty)}</select></label>`;
  const check=(key,label,value,disabled=false)=>`<label class="ci-check"><input type="checkbox" data-ci-field="${key}" ${value?'checked':''} ${disabled?'disabled':''}>${esc(label)}</label>`;
  const options=()=>state.catalog?.options||{};
  function loraWeights(row,index){
    if(state.loraAdvanced)return `<div class="ci-lora-weights">${number(`loras.${index}.strengthModel`,tr('strengthModel'),row.strengthModel,-20,20,.05)}${number(`loras.${index}.strengthClip`,tr('strengthClip'),row.strengthClip,-20,20,.05)}</div>`;
    const mixed=row.strengthModel!==row.strengthClip;
    return `<div class="ci-lora-weights is-linked"><label class="field"><span>${tr('loraWeight')}</span><input type="number" data-ci-field="loras.${index}.weight" value="${mixed?'':esc(row.strengthModel)}" min="-20" max="20" step="0.05" title="${tr('loraLinkedHelp')}" ${mixed?`placeholder="${tr('loraMixed')}" aria-describedby="ci-lora-mixed-${index}"`:'required'}></label>${mixed?`<small id="ci-lora-mixed-${index}" class="ci-lora-mixed">${tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip})}</small>`:''}</div>`;
  }
  function loraIdentity(name){
    const info=loraPresentations.get(loraKey(name)),filename=name.replaceAll('\\','/').split('/').pop();
    const title=info?.displayName||loraLabels[state.environmentId+'|'+name.replaceAll('\\','/').toLowerCase()]||filename;
    const subtitle=[info?.version,info?.base].filter(Boolean).join(' · '),preview=safeComposerLoraPreviewUrl(info?.previewUrl);
    return `<span class="ci-lora-thumb" aria-hidden="true"><span>${icon('image')||'LoRA'}</span>${preview?`<img src="${esc(preview)}" alt="" loading="lazy">`:''}</span><div class="ci-lora-name"><strong>${esc(title)}</strong>${subtitle?`<span class="ci-lora-subtitle">${esc(subtitle)}</span>`:''}<small title="${esc(name)}">${esc(name)}</small></div>`;
  }
  function paintLoraIdentity(name){
    for(const slot of host?.querySelectorAll('[data-ci-lora-name]')||[])if(slot.dataset.ciLoraName===name)slot.innerHTML=loraIdentity(name);
    paintTriggers();
  }
  function triggerView(row,index){
    const info=loraPresentations.get(loraKey(row.name)),words=info?.triggerWords||[];
    if(!info)return `<small class="muted">${tr(loraAttempted.has(loraKey(row.name))?'triggersUnavailable':'triggersLoading')}</small>`;
    if(!words.length)return `<small class="muted">${tr('noTriggers')}</small>`;
    return `<span class="ci-trigger-label">${tr('triggers')}</span><div class="ci-trigger-chips">${words.map((word,i)=>{const included=hasPromptTrigger(state.draft.prompt,word);return `<button type="button" class="ci-trigger" data-ci-action="trigger" data-value="${index}:${i}" title="${esc(tr(included?'triggerIncluded':'insertTrigger'))}" ${included?'disabled':''}>${included?'✓ ':'+ '}${esc(word)}</button>`;}).join('')}</div>${words.length>1?button('triggers',tr('insertTriggers'),{value:index,disabled:words.every(word=>hasPromptTrigger(state.draft.prompt,word))}):''}`;
  }
  function paintTriggers(){for(const slot of host?.querySelectorAll('[data-ci-triggers]')||[]){const index=Number(slot.dataset.ciTriggers),row=state.draft.loras[index];if(row)slot.innerHTML=triggerView(row,index);}}
  function outputFolderView(){
    const output=options().output||{},root=output.root||'',subfolder=state.draft.output.subfolder,auto=(recipe()?.defaultOutputSubfolder||`AWIW/${state.draft.recipeId||'…'}/YYYY-MM-DD`).replace('%date:yyyy-MM-dd%','YYYY-MM-DD'),relative=subfolder==='.'?'':subfolder||auto;
    const separator=root.includes('\\')?'\\':'/',destination=root?root.replace(/[\\/]+$/,'')+(relative?separator+relative.replaceAll('/',separator):''):tr('comfyOutput')+(relative?' / '+relative:'');
    return `<div class="ci-output-folder"><div class="field"><label for="ci-output-subfolder">${tr('saveFolder')}</label><div class="ci-folder-input"><input id="ci-output-subfolder" type="text" data-ci-field="output.subfolder" value="${esc(subfolder)}" maxlength="${output.maxSubfolderLength||180}" placeholder="${tr('automaticFolder')}" spellcheck="false" aria-describedby="ci-output-help">${button('browse-output',tr('browseFolder'),{disabled:!root||!output.browseable})}${button('reset-output',tr('automatic'),{disabled:!subfolder})}</div></div><p id="ci-output-help" class="muted small">${tr('saveFolderHelp')}</p><code data-ci-output-path>${esc(destination)}</code></div>`;
  }
  function updatePromptFields(){for(const key of ['prompt','negativePrompt']){const field=host?.querySelector(`[data-ci-field="${key}"]`);if(field&&field.value!==state.draft[key])field.value=state.draft[key];}paintTriggers();const undo=host?.querySelector('[data-ci-action="undo-cleanup"]');if(undo)undo.disabled=!cleanupUndo;}
  function hydrateLoras(){
    if(loraHydrating||!host||!state.catalog||!state.environmentId)return;
    const own=epoch,environmentId=state.environmentId,signal=controller.signal;
    loraHydrating=true;
    const worker=async()=>{
      while(own===epoch&&!signal.aborted){
        const row=state.draft.loras.find(item=>!loraAttempted.has(loraKey(item.name)));
        if(!row)return;
        const name=row.name,key=loraKey(name);loraAttempted.add(key);
        try{
          const info=await resolveComposerLoraAsset({name,environmentId,fetcher,signal});
          if(own!==epoch||signal.aborted)return;
          loraPresentations.set(key,info);paintLoraIdentity(name);
        }catch{if(own!==epoch||signal.aborted)return;paintTriggers();}
      }
    };
    void Promise.all(Array.from({length:3},worker)).finally(()=>{if(own===epoch)loraHydrating=false;});
  }
  function context(){return `<div class="ci-context"><div class="ci-environment">${state.environments.length>1?`<label class="field"><span>${tr('environment')}</span><select data-ci-environment ${state.submitting?'disabled':''}>${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label>`:state.environments.length?`<span class="muted small">${tr('environment')}</span><strong>${esc(environment()?.name||'ComfyUI')}</strong>`:''}<span class="ci-connection ${state.catalog?'is-ready':''}" role="status">${state.catalog?tr('ready'):state.loading?tr('loading'):''}</span></div><div class="ci-context-actions">${button('refresh',tr('refresh'),{disabled:state.loading||state.starting||state.submitting})}${button('launcher',tr('launcher'))}</div></div>`;}
  function connectionNotice(){
    if(state.loading)return `<div class="ci-notice" role="status">${tr('loading')}</div>`;
    if(state.catalog)return '';
    return `<div class="ci-notice"><h2>${tr(state.environments.length?'offline':'noEnvironment')}</h2><p>${tr(state.environments.length?'offlineHelp':'registerHelp')}</p>${state.error?`<p class="ci-error" role="alert">${esc(state.error)}</p>`:''}${environment()?.root?button('start',tr(state.starting?'starting':'start'),{primary:true,disabled:state.starting}):''}${button('launcher',tr('launcher'))}${state.environments.length?button('refresh',tr('retry'),{disabled:state.starting}):''}</div>`;
  }
  function fields(){
    const d=state.draft,r=recipe(),o=options();
    const recipeOptions=[true,false].map(ready=>{const items=(state.catalog?.recipes||[]).filter(item=>Boolean(item.available)===ready);return items.length?`<optgroup label="${tr(ready?'availablePresets':'unavailablePresets')}">${items.map(item=>`<option value="${esc(item.id)}" ${d.recipeId===item.id?'selected':''}>${esc(item.name)}</option>`).join('')}</optgroup>`:'';}).join('');
    return `<form id="ci-generation-form" class="ci-form"><fieldset ${!state.catalog||state.submitting?'disabled':''}>
      <section class="ci-section"><div class="ci-section-heading"><h2>${tr('modelSection')}</h2>${r?.available?`<span class="ci-tag">${tr('ready')}</span>`:''}</div>
        <label class="field"><span>${tr('preset')}</span><select data-ci-field="recipeId">${recipeOptions}</select></label>
        ${r?.modelSelection?`<div class="ci-two">${choice('modelName',tr('model'),r.modelChoices,d.modelName,'—')}${choice('vaeName',tr('vae'),r.vaeChoices,d.vaeName,tr('embedded'))}</div><p class="muted small">${tr('modelHelp')}</p>`:''}
        ${r?.components?.length?`<details data-ci-details="components"><summary>${tr('modelFiles')}</summary><ul class="ci-component-list">${r.components.map(item=>`<li><strong>${esc(item.label)}</strong><span>${esc(item.name||item.status)}</span></li>`).join('')}</ul></details>`:''}
        ${r&&!r.available?`<p class="ci-error">${esc(r.reason||tr('unavailable'))}</p><div>${button('hub',tr('hub'))}${button('nodes',tr('nodes'))}</div>`:''}
      </section>
      <section class="ci-section ci-loras"><div class="ci-section-heading"><h2>${tr('loras')} <span class="ci-count">${d.loras.length}</span></h2><div class="ci-lora-actions"><button type="button" class="button ci-lora-advanced" data-ci-action="lora-advanced" aria-pressed="${state.loraAdvanced}">${tr('loraAdvanced')}</button>${button('add-lora',tr('addLora'),{disabled:!state.catalog||d.loras.length>=64})}</div></div>
        ${d.loras.length?`<div class="ci-lora-list">${d.loras.map((row,index)=>`<div class="ci-lora"><div class="ci-lora-identity" data-ci-lora-name="${esc(row.name)}">${loraIdentity(row.name)}</div>${loraWeights(row,index)}<button type="button" class="ci-remove" data-ci-action="remove-lora" data-value="${index}" aria-label="${tr('remove')} ${esc(row.name)}">×</button><div class="ci-lora-triggers" data-ci-triggers="${index}">${triggerView(row,index)}</div></div>`).join('')}</div>`:`<p class="muted small">${tr('loraHelp')}</p>`}
      </section>
      <section class="ci-section"><div class="ci-prompt-tools"><label>${tr('cleanupNewlines')}<select data-ci-cleanup-newlines>${['keep','comma','space'].map(mode=>`<option value="${mode}" ${cleanupNewlines===mode?'selected':''}>${tr('newlines_'+mode)}</option>`).join('')}</select></label>${button('cleanup',tr('cleanup'))}${button('undo-cleanup',tr('undoCleanup'),{disabled:!cleanupUndo})}</div><p class="muted small">${tr('cleanupHelp')}</p><label class="field"><span>${tr('positive')}</span><textarea data-ci-field="prompt" maxlength="262144" placeholder="${tr('positivePlaceholder')}" required>${esc(d.prompt)}</textarea></label>
        ${r?.supportsNegativePrompt===false?`<p class="muted small">${tr('noNegative')}</p>`:`<label class="field"><span>${tr('negative')}</span><textarea class="ci-negative" data-ci-field="negativePrompt" maxlength="262144" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></label>`}
      </section>
      <section class="ci-section"><div class="ci-section-heading"><h2>${tr('generation')}</h2><div class="ci-presets">${['square','portrait','landscape'].map(key=>button('size',tr(key),{value:key})).join('')}</div></div>
        <div class="ci-generation-grid">${number('width',tr('width'),d.width,512,2048,64)}${number('height',tr('height'),d.height,512,2048,64)}${number('generation.seed',tr('seed'),d.generation.seed,0,2 ** 50)}</div>
        <div class="ci-seed-option">${check('random',tr('random'),state.random)}</div>
        <div class="ci-sampling-grid">${number('generation.steps',tr('steps'),d.generation.steps,1,1000)}${number('generation.cfg',tr('cfg'),d.generation.cfg,0,100,.1)}${choice('generation.sampler',tr('sampler'),o.samplers,d.generation.sampler)}${choice('generation.scheduler',tr('scheduler'),o.schedulers,d.generation.scheduler)}</div>
      </section>
      <section class="ci-section"><h2>${tr('output')}</h2>${outputFolderView()}<details data-ci-details="output"><summary>${tr('fileSettings')}</summary><div class="ci-stack"><div class="ci-two">${choice('output.format',tr('format'),['png','jpeg','webp'],d.output.format)}${d.output.format==='png'?number('output.pngCompression',tr('compression'),d.output.pngCompression,0,9):number('output.quality',tr('quality'),d.output.quality,1,100)}</div>${check('output.embedWorkflow',tr('embed'),d.output.embedWorkflow)}
        <div class="ci-processing"><div>${check('includeRefiner',tr('refine'),d.includeRefiner,r?.processing?.refiner?.available===false&&!d.includeRefiner)}${r?.processing?.refiner?.available===false?`<p class="muted small">${esc(r.processing.refiner.reason)}</p>`:''}${d.includeRefiner?`${number('refiner.strength',tr('strength'),d.refiner.strength,0,2,.05)}<p class="muted small">${tr('refineHelp')}</p>`:''}</div><div>${check('includeUpscale',tr('upscale'),d.includeUpscale,r?.processing?.upscale?.available===false&&!d.includeUpscale)}${r?.processing?.upscale?.available===false?`<p class="muted small">${esc(r.processing.upscale.reason)}</p>`:''}${d.includeUpscale?choice('upscale.target',tr('target'),['2k','4k'],d.upscale.target):''}</div></div>
      </div></details></section>
      </fieldset></form>`;
  }
  const imageFiles=job=>(job?.files||[]).filter(file=>/\.(?:png|jpe?g|webp|avif)$/i.test(file.filename)&&file.type==='output'&&typeof file.url==='string'&&file.url.startsWith('/api/comfy/'));
  function elapsed(job){const start=Date.parse(job?.startedAt||job?.createdAt),end=Date.parse(job?.finishedAt)||Date.now();return Number.isFinite(start)?`${Math.max(0,Math.floor((end-start)/60000))}:${String(Math.max(0,Math.floor((end-start)/1000))%60).padStart(2,'0')}`:'—';}
  function resultView(){
    const job=state.selected,files=imageFiles(job),file=files[state.file]||files[0],running=state.jobs.find(item=>item.status==='running')||state.jobs.find(active),p=running?.progress?.node||{},hasProgress=Number.isFinite(p.value)&&p.max>0;
    return `<div class="ci-result-header"><h2>${tr('result')}</h2><span class="muted small">${job?`${esc(tr(job.status))} · ${elapsed(job)}`:''}</span></div>
      ${state.historyError?`<div class="ci-history-error ci-error" role="status">${esc(state.historyError)} ${button('poll',tr('checkJob'))}</div>`:''}
      ${state.uncertain?`<p class="ci-uncertain ci-error">${tr('networkHelp')} ${button('recover',tr('reconnect'))}</p>`:''}
      ${running?`<div class="ci-progress" role="status"><div><span>${esc(tr(running.status))} · ${elapsed(running)}${hasProgress?` · ${p.value} / ${p.max}`:''}</span>${button('stop',tr('stop'),{value:running.promptId,disabled:state.canceling})}</div><progress ${hasProgress?`value="${Math.min(p.value,p.max)}" max="${p.max}"`:''} aria-label="${tr('progress')}"></progress></div>`:''}
      <div class="ci-stage">${file?`<button type="button" class="ci-image-open" data-ci-action="enlarge" aria-label="${tr('enlarge')}"><img src="${esc(file.url)}" alt="${esc(job.name||tr('result'))}"></button>`:`<div class="ci-empty">${icon('image')}<h3>${tr(job?(active(job)?'waiting':'noFiles'):'emptyTitle')}</h3><p>${job?esc(job.error||tr(active(job)?'readyHelp':'checkJob')):tr('emptyHelp')}</p></div>`}</div>
      ${files.length>1?`<div class="ci-files">${files.map((item,index)=>`<button type="button" class="button" data-ci-action="file" data-value="${index}" aria-pressed="${item===file}">${index+1}</button>`).join('')}</div>`:''}
      ${job?`<div class="ci-result-actions">${file?`${button('edit-image',tr('editImage'),{value:JSON.stringify({environmentId:state.environmentId,promptId:job.promptId,fileIndex:Number.isInteger(file.index)?file.index:job.files.indexOf(file)})})}${typeof openVideo==='function'?button('create-video',tr('createVideo'),{value:JSON.stringify({environmentId:state.environmentId,promptId:job.promptId,fileIndex:Number.isInteger(file.index)?file.index:job.files.indexOf(file)})}):''}${button('enlarge',tr('enlarge'))}<a class="button" href="${esc(file.url)}" download="${esc(file.filename)}">${tr('download')}</a>`:''}${button('reuse',tr('reuse'),{disabled:!job.settings||state.submitting})}${button('workflow',tr('workspace'),{disabled:!job.graph&&!job.prompt})}${button('gallery',tr('gallery'))}</div>${settingsView(job)}`:''}
      ${state.jobs.length?`<h2>${tr('recent')}</h2><div class="ci-run-list" aria-label="${tr('recent')}">${state.jobs.slice(0,18).map(item=>{const preview=imageFiles(item)[0];return `<button type="button" class="ci-run" data-ci-action="select-job" data-value="${esc(item.promptId)}" aria-label="${esc(item.name||tr('result'))} · ${esc(tr(item.status))}" aria-pressed="${item.promptId===state.selectedId}">${preview?`<img src="${esc(preview.url)}" alt="" loading="lazy">`:`<span class="ci-run-placeholder">${icon(active(item)?'play':'image')}</span>`}<small>${esc(tr(item.status))}</small><small>${esc(new Date(item.createdAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))}</small></button>`;}).join('')}</div>`:''}`;
  }
  function settingsView(job){const s=job.settings;if(!s)return '';return `<details class="ci-result-settings"><summary>${tr('details')}</summary><dl><dt>${tr('preset')}</dt><dd>${esc(s.recipeId)}</dd>${s.modelName?`<dt>${tr('model')}</dt><dd>${esc(s.modelName)}</dd>`:''}<dt>${tr('size')}</dt><dd>${s.width} × ${s.height}</dd><dt>${tr('usedSeed')}</dt><dd>${esc(s.generation?.seed)}</dd><dt>${tr('sampling')}</dt><dd>${esc(s.generation?.steps)} / CFG ${esc(s.generation?.cfg)} / ${esc(s.generation?.sampler)} / ${esc(s.generation?.scheduler)}</dd></dl><pre>${esc(s.prompt)}</pre></details>`;}
  function submitView(){return `<div class="ci-submit"><small>${tr(state.storageError?'storageError':'local')}</small><button class="button primary" type="submit" form="ci-generation-form" ${!recipe()?.available||state.submitting||state.uncertain?'disabled':''}>${icon('play')}${tr(state.submitting?'submitting':'generate')}</button><p class="ci-error" data-ci-form-error role="alert">${state.catalog?esc(state.error):''}</p></div>`;}
  function render(){return `<section class="ci-workspace"><div data-ci-create style="display:contents" ${editorVisible?'hidden':''}><div class="ci-toolbar"><div data-ci-context>${context()}${editorStarted?button('resume-edit',tr('resumeEdit')):''}</div><div data-ci-submit>${submitView()}</div></div><div class="ci-scroll"><div data-ci-connection>${connectionNotice()}</div><div class="ci-columns"><div data-ci-form>${fields()}</div><section class="ci-results" aria-label="${tr('result')}" data-ci-results>${resultView()}</section></div></div><div data-ci-dialogs></div><dialog class="ci-image-dialog" aria-label="${tr('enlarge')}"><div class="ci-dialog-header"><strong>${tr('result')}</strong>${button('close-preview',tr('close'))}</div><img alt="${tr('result')}"></dialog></div><div class="ci-editor-slot" data-ci-editor ${editorVisible?'':'hidden'}></div></section>`;}
  function paintForm(){const slot=host?.querySelector('[data-ci-form]');if(!slot)return;const opened=[...slot.querySelectorAll('details[open][data-ci-details]')].map(item=>item.dataset.ciDetails);const scrolls=[slot,host.querySelector('.ci-scroll')].filter(Boolean).map(element=>[element,element.scrollTop]);slot.innerHTML=fields();for(const item of slot.querySelectorAll('[data-ci-details]'))if(opened.includes(item.dataset.ciDetails))item.open=true;host.querySelector('[data-ci-submit]').innerHTML=submitView();for(const [element,top] of scrolls)element.scrollTop=top;}
  function paintConnection(){if(!host)return;host.querySelector('[data-ci-context]').innerHTML=context()+(editorStarted?button('resume-edit',tr('resumeEdit')):'');host.querySelector('[data-ci-connection]').innerHTML=connectionNotice();}
  function paintResults(){
    const slot=host?.querySelector('[data-ci-results]');if(!slot)return;
    const next=resultView();if(next===resultHtml)return;resultHtml=next;
    const list=slot.querySelector('.ci-run-list'),left=list?.scrollLeft||0,details=slot.querySelector('details')?.open;
    const template=document.createElement('div');template.innerHTML=next;
    if(details&&template.querySelector('details'))template.querySelector('details').open=true;
    // Keep unchanged controls and decoded images connected while progress changes.
    // Replacing the whole pane between pointerdown and pointerup loses the click.
    patchAssetWorkspace(slot,template,{gridSelector:'.ci-run-list',cardAttribute:'data-value'});
    if(slot.querySelector('.ci-run-list'))slot.querySelector('.ci-run-list').scrollLeft=left;
  }
  function applyRecipe(id){const r=state.catalog?.recipes.find(item=>item.id===id);state.draft.recipeId=id;if(r){const d=r.defaults||{};state.draft.width=d.width||1024;state.draft.height=d.height||1024;Object.assign(state.draft.generation,d);delete state.draft.generation.width;delete state.draft.generation.height;state.draft.modelName='';state.draft.vaeName='';}persist();paintForm();}
  function resetEnvironment(id){Object.assign(state,{environmentId:id,catalog:null,loading:true,starting:false,canceling:false,jobs:[],selected:null,selectedId:'',file:0,uncertain:false,error:'',historyError:''});}
  async function refresh(){
    if(checking||!host)return;checking=true;const own=epoch;state.loading=true;state.error='';paintConnection();
    try{const data=await api('/environments');state.environments=data.items||[];
      if(!environment()){
        const previous=state.environmentId,next=state.environments[0]?.id||'';
        if(previous!==next){resetEnvironment(next);persist();
          // Replacing a removed environment invalidates its pending requests as
          // well as its visible result, just like an explicit environment change.
          if(previous){mount(host);return;}
        }
      }
      persist();if(!state.environmentId){state.catalog=null;return;}const catalog=await api(path('/image/catalog'));state.catalog=catalog;state.starting=false;if(!recipe())applyRecipe(catalog.recipes.find(r=>r.available)?.id||catalog.recipes[0]?.id||'');await poll();}
    catch(error){if(error.name!=='AbortError'){state.catalog=null;state.error=error.message;if(state.environmentId)await poll();}}
    finally{if(own===epoch){checking=false;state.loading=false;paintConnection();paintForm();loraAttempted.clear();hydrateLoras();if(pendingImage)beginImageEdit(pendingImage);}}
  }
  async function loadJob(id){const job=await api(path('/image/jobs/'+encodeURIComponent(id)));if(state.selectedId!==id)return;state.selected=job.job||job;if(job.connectionError)state.historyError=job.connectionError;paintResults();}
  async function poll(){
    if(polling||!state.environmentId||!host)return;polling=true;const own=epoch;
    try{const data=await api(path('/image/jobs'));state.jobs=data.items||data.jobs||[];state.historyError=data.error||'';if(!state.selectedId&&state.jobs.length)state.selectedId=state.jobs[0].promptId;const selected=state.jobs.find(item=>item.promptId===state.selectedId);if(selected){if(!state.selected||state.selected.status!==selected.status||active(selected)||!state.selected.files?.length)await loadJob(selected.promptId);else state.selected={...state.selected,...selected,graph:state.selected.graph,prompt:state.selected.prompt};}paintResults();return !data.error&&!state.selected?.connectionError;}
    catch(error){if(error.name!=='AbortError'){state.historyError=tr('historyError')+' '+error.message;paintResults();}}
    finally{if(own===epoch)polling=false;}
  }
  async function submit(){
    if(state.submitting||state.uncertain||!recipe()?.available)return;
    const form=host?.querySelector('form');if(!form?.reportValidity())return;
    const own=epoch,settings=clone(state.draft);if(recipe().supportsNegativePrompt===false)settings.negativePrompt='';
    if(state.random){const buffer=new Uint32Array(1);globalThis.crypto.getRandomValues(buffer);settings.generation.seed=buffer[0];}
    state.submitting=true;state.error='';paintForm();paintConnection();
    try{const data=await api(path('/image/generate'),{settings});const job=data.job;state.selectedId=job?.promptId||data.prompt_id;state.file=0;state.selected={...job,promptId:state.selectedId,settings:data.settings||job?.settings||settings,graph:data.graph||job?.graph};state.jobs=[state.selected,...state.jobs.filter(item=>item.promptId!==state.selectedId)];paintResults();await poll();}
    catch(error){if(error.name!=='AbortError'){state.error=error.message;if(!error.statusCode||error.statusCode>=500){state.uncertain=true;state.error=tr('networkHelp');}paintResults();}}
    finally{if(own===epoch){state.submitting=false;paintForm();paintConnection();}}
  }
  function setField(field){
    const key=field.dataset.ciField;if(!key)return;
    const value=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
    const loraField=/^loras\.(\d+)\.(weight|strengthModel|strengthClip)$/.exec(key);
    if(loraField){
      const row=state.draft.loras[Number(loraField[1])];if(!row||!Number.isFinite(value))return;
      if(loraField[2]==='weight'){
        row.strengthModel=value;row.strengthClip=value;
        field.required=true;field.removeAttribute('placeholder');field.removeAttribute('aria-describedby');field.closest('.ci-lora-weights')?.querySelector('.ci-lora-mixed')?.remove();
      }else row[loraField[2]]=value;
    }else if(key==='random')state.random=value;
    else{const bits=key.split('.');let target=state.draft;while(bits.length>1){target=target[bits.shift()];if(!target)return;}target[bits[0]]=value;}
    persist();
    if(key==='prompt'||key==='negativePrompt'){cleanupUndo=null;updatePromptFields();}
    if(key==='output.subfolder'){
      const output=host?.querySelector('.ci-output-folder'),template=document.createElement('div');template.innerHTML=outputFolderView();
      if(output){output.querySelector('[data-ci-output-path]').textContent=template.querySelector('[data-ci-output-path]').textContent;output.querySelector('[data-ci-action="reset-output"]').disabled=!state.draft.output.subfolder;}
    }
  }
  async function action(name,value){
    const own=epoch;
    if(name==='resume-edit'){editorVisible=true;paintEditorMode();return;}
    if(name==='create-video'){
      const target=JSON.parse(value);
      if(typeof target?.environmentId==='string'&&typeof target?.promptId==='string'&&Number.isInteger(target.fileIndex)&&target.fileIndex>=0)openVideo?.(target);
      return;
    }
    if(name==='edit-image'){
      // Keep the visible output's identity even if a background history request
      // is replacing state.selected while this button is being clicked.
      const target=JSON.parse(value);
      if(typeof target?.environmentId!=='string'||typeof target?.promptId!=='string'||!Number.isInteger(target.fileIndex)||target.fileIndex<0)return;
      beginImageEdit(target);paintConnection();return;
    }
    if(name==='cleanup'){
      const before={prompt:state.draft.prompt,negativePrompt:state.draft.negativePrompt},after={prompt:cleanupPrompt(before.prompt,{newlineMode:cleanupNewlines}),negativePrompt:recipe()?.supportsNegativePrompt===false?before.negativePrompt:cleanupPrompt(before.negativePrompt,{newlineMode:cleanupNewlines})};
      if(before.prompt===after.prompt&&before.negativePrompt===after.negativePrompt){toast(tr('alreadyClean'));return;}
      cleanupUndo=before;Object.assign(state.draft,after);persist();updatePromptFields();toast(tr('cleaned'));return;
    }
    if(name==='undo-cleanup'){if(cleanupUndo){Object.assign(state.draft,cleanupUndo);cleanupUndo=null;persist();updatePromptFields();}return;}
    if(name==='trigger'||name==='triggers'){
      const [index,wordIndex]=String(value).split(':').map(Number),row=state.draft.loras[index],words=loraPresentations.get(loraKey(row?.name))?.triggerWords||[],chosen=name==='trigger'?[words[wordIndex]]:words;
      const next=insertPromptTriggers(state.draft.prompt,chosen);if(next.length>262144)throw new Error(tr('promptTooLong'));
      cleanupUndo=null;state.draft.prompt=next;persist();updatePromptFields();return;
    }
    if(name==='browse-output'){
      const output=options().output;if(!output?.root||!output.browseable)return;
      const selected=await picker.choose({initialPath:output.root,title:tr('chooseOutputFolder'),signal:controller.signal});if(own!==epoch||!selected)return;
      const relative=relativeOutputFolder(output.root,selected);if(relative===null)throw new Error(tr('outsideOutput'));
      state.error='';state.draft.output.subfolder=relative;persist();paintForm();return;
    }
    if(name==='reset-output'){state.error='';state.draft.output.subfolder='';persist();paintForm();return;}
    if(name==='lora-advanced'){state.loraAdvanced=!state.loraAdvanced;loraViewPreference=state.loraAdvanced;persist();paintForm();host?.querySelector('[data-ci-action="lora-advanced"]')?.focus();return;}
    if(name==='add-lora')return loraPicker.open({host:host.querySelector('[data-ci-dialogs]'),environmentId:state.environmentId,files:options().loras||[],focusReturn:()=>host?.querySelector('[data-ci-action="add-lora"]')?.focus()});
    if(name==='enlarge'){
      const files=imageFiles(state.selected),file=files[state.file]||files[0],dialog=host.querySelector('.ci-image-dialog');
      if(file&&dialog){dialog.querySelector('img').src=file.url;dialog.showModal();}return;
    }
    if(name==='close-preview'){host.querySelector('.ci-image-dialog')?.close();return;}
    if(name==='refresh')return refresh();
    if(name==='poll')return poll();
    if(name==='recover'){await refresh();if(state.catalog&&(await poll())===true){state.uncertain=false;paintForm();paintResults();}return;}
    if(name==='launcher')return navigate('comfy','launcher');
    if(name==='hub')return navigate('comfy','model-hub');
    if(name==='nodes')return navigate('comfy','workspace');
    if(name==='gallery')return navigate('assets','images');
    if(name==='start'){state.starting=true;state.error='';paintConnection();try{await api(path('/runtime/start'),{});}catch(error){if(own===epoch)state.starting=false;throw error;}return;}
    if(name==='size'){const base=recipe()?.defaults?.width||1024;const long=base===512?768:1536;[state.draft.width,state.draft.height]=value==='portrait'?[base,long]:value==='landscape'?[long,base]:[base,base];persist();paintForm();return;}
    if(name==='remove-lora'){state.draft.loras.splice(Number(value),1);persist();paintForm();return;}
    if(name==='select-job'){state.selectedId=value;state.selected=null;state.file=0;await loadJob(value);return;}
    if(name==='file'){state.file=Number(value);paintResults();return;}
    if(name==='reuse'&&state.selected?.settings){cleanupUndo=null;state.draft=restoreImageDraft(state.selected.settings);state.random=false;state.loraAdvanced=loraViewPreference??state.draft.loras.some(row=>row.strengthModel!==row.strengthClip);persist();paintForm();hydrateLoras();return;}
    if(name==='workflow'&&state.selected){const job=state.selected;return openWorkflow({name:job.name||'Image',environmentId:state.environmentId,workflow:job.graph||job.prompt,format:job.graph?'comfy-ui':'comfy-api'});}
    if(name==='stop'){state.canceling=true;paintResults();try{await api(path('/cancel'),{promptId:value});toast(tr('cancelRequested'));await poll();}finally{if(own===epoch){state.canceling=false;paintResults();}}}
  }
  function unmount(){editor.unmount();picker.cancel();loraPicker.unmount();host?.querySelector('.ci-image-dialog[open]')?.close();if(state.submitting)state.uncertain=true;epoch++;controller?.abort();clearInterval(timer);host=null;polling=false;checking=false;loraHydrating=false;loraAttempted.clear();loraPresentations.clear();state.submitting=false;state.canceling=false;resultHtml='';}
  function mount(element){unmount();host=element;controller=new AbortController();host.innerHTML=render();const signal=controller.signal;
    editor.mount(host.querySelector('[data-ci-editor]'));if(pendingImage&&state.environmentId)beginImageEdit(pendingImage);
    host.addEventListener('error',event=>{if(event.target.matches?.('.ci-lora-thumb > img'))event.target.remove();},{signal,capture:true});
    host.addEventListener('submit',event=>{if(!event.target.matches('.ci-form'))return;event.preventDefault();void submit();},{signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ci-field]')&&event.target.tagName!=='SELECT')setField(event.target);},{signal});
    host.addEventListener('change',event=>{const field=event.target;
      if(field.matches('[data-ci-cleanup-newlines]')){cleanupNewlines=field.value;persist();return;}
      if(field.matches('[data-ci-environment]')){resetEnvironment(field.value);persist();mount(host);return;}
      if(field.dataset.ciField==='recipeId'){applyRecipe(field.value);return;}
      setField(field);if(['output.format','includeRefiner','includeUpscale'].includes(field.dataset.ciField))paintForm();
    },{signal});
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ci-action]');if(!control)return;void action(control.dataset.ciAction,control.dataset.value).catch(error=>{if(error.name!=='AbortError'){state.error=error.message;paintConnection();paintForm();toast(error.message);}});},{signal});
    void refresh();timer=setInterval(async()=>{if(document.hidden)return;const own=epoch;if(state.starting){try{const result=await api(path('/runtime'));const runtime=result.runtime||result;if(['failed','stopped','running'].includes(runtime.state)){if(runtime.state!=='running')state.starting=false;await refresh();}}catch{if(own===epoch){state.starting=false;paintConnection();}}}else if(state.catalog)void poll();},pollMs);timer.unref?.();
  }
  return {render,mount,unmount,openImage(value){if(!value||!(typeof value.assetId==='string'||typeof value.sourceId==='string'||typeof value.promptId==='string'&&Number.isInteger(value.fileIndex)))return false;pendingImage={...value};navigate('composer','image');if(host&&pendingImage)beginImageEdit(pendingImage);return true;},openPrompt(value){if(typeof value?.text!=='string'||!value.text.trim())return false;editorVisible=false;cleanupUndo=null;state.draft.prompt=value.text.slice(0,262144);if(typeof value.negativePrompt==='string')state.draft.negativePrompt=value.negativePrompt.slice(0,262144);persist();navigate('composer','image');paintEditorMode();toast(tr('imported'));return true;}};
}
