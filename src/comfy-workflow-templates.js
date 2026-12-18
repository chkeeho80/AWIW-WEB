import { t } from '../shared/i18n.js';
import './locales/comfy-workflow-templates.js';
import { createNodeBridge } from './comfy-node-bridge.js';
import { matchCatalogName } from './comfy-metadata-workflow.js';
import { recommendWorkflowResolution, workflowUpscaleDimensions } from './comfy-workflow-resolution.js';
import {pageZoom} from './ui-geometry.js';

const tr=(key,values)=>t(`comfyTemplates.${key}`,values);
const resolutions=[['512x512','square'],['1024x1024','square'],['832x1216','portrait'],['1216x832','landscape'],['768x1344','tall'],['1344x768','wide'],['1536x1536','squareLarge']];
const validDimension=value=>Number.isInteger(value)&&value>=512&&value<=2048&&value%64===0;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const strings=value=>Array.isArray(value)&&value.every(item=>typeof item==='string'&&item.length>0);
const validWeight=value=>Number.isFinite(value)&&value>=-20&&value<=20;
const advancedOptions=[
  {id:'multiline',field:'useMultilineText',capability:'optionalMultilineText',label:'multiline',help:'multilineHelp'},
  {id:'refiner',field:'useRefiner',capability:'optionalRefiner',label:'refiner',help:'refinerHelp'},
  {id:'upscale',field:'useUpscale',capability:'optionalUpscale',label:'upscale',help:'upscaleHelp'},
];
const fields=['seed','steps','cfg','sampler','scheduler'];
const numericFields={seed:{min:0,max:2**50,step:1},steps:{min:1,max:1000,step:1},cfg:{min:0,max:100,step:0.1}};

export function createComfyWorkflowTemplates({esc,toast=()=>{},onNodes=()=>{},onLauncher=()=>{},onModels=()=>{},onUpdates=()=>{},onCheck,onPickLora,bridge=createNodeBridge({channel:'awiw-comfy-workflow',timeoutMs:20000,unavailableMessage:()=>tr('unavailable'),failedMessage:()=>tr('failed')})}={}) {
  let host=null,frame=null,events=null,frameEvents=null,dialog=null,opener=null;
  let generation=0,stage='closed',discovery=null,recipeId='',width=1024,height=1024,prompt='',negativePrompt='',modelName='',vaeName='',error='';
  let advancedOpen=false,settingsOpen=false,sourceNoticesOpen=false,draft=null,pendingOpen=false,initialized=false,loras=[],settings={},fixedModelAccepted=false,vaeReviewed=true,availability='checking';
  let availabilityKnown=typeof onCheck==='function',resumePending=false,resumeDestination='launcher';
  const isBusy=()=>stage==='opening'||stage==='preparing';
  const connectionReady=()=>!availabilityKnown||availability==='ready';
  const choices={useMultilineText:false,useRefiner:false,useUpscale:false};
  let recommended=null,settingsRequested=false,output={format:'png',quality:95,pngCompression:4,embedWorkflow:true},refiner={mode:'polish',strength:0.55},upscale={target:'2k'};
  const selected=()=>discovery?.recipes.find(recipe=>recipe.id===recipeId);
  const configurable=()=>selected()?.settingsVersion===1;
  const supports=option=>selected()?.[option.capability]===true&&(option.id==='multiline'||configurable());
  const normalizeChoices=()=>advancedOptions.forEach(option=>{if(!supports(option))choices[option.field]=false;});
  const optionNames=key=>discovery?.options?.[key]||[];
  const modelNames=()=>selected()?.modelChoices||[];
  const vaeNames=()=>selected()?.vaeChoices||optionNames('vaes');
  const extended=()=>fields.every(field=>Object.hasOwn(selected()?.defaults||{},field));
  const resolution=()=>recommended?.width===width&&recommended?.height===height?'recommended':resolutions.find(([value])=>value===`${width}x${height}`)?.[0]||'custom';
  const resetOutput=()=>{settingsRequested=false;output={format:'png',quality:95,pngCompression:4,embedWorkflow:true};refiner={mode:'polish',strength:0.55};upscale={target:'2k'};};
  const upscaleSize=()=>validDimension(width)&&validDimension(height)?workflowUpscaleDimensions(width,height,upscale.target):null;
  const validOutput=()=>['png','jpeg','webp'].includes(output.format)&&Number.isInteger(output.quality)&&output.quality>=1&&output.quality<=100&&Number.isInteger(output.pngCompression)&&output.pngCompression>=0&&output.pngCompression<=9&&typeof output.embedWorkflow==='boolean';
  const selectionSummary=()=>{const count=advancedOptions.filter(option=>choices[option.field]&&supports(option)).length;return tr(count?'advancedSelected':'advancedOptional',{count});};
  const button=(action,label,disabled=false,primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-workflow-template="${action}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  const selectedOptions=(names,value,placeholder)=>`<option value="">${esc(tr(placeholder))}</option>${names.map(name=>`<option value="${esc(name)}" ${name===value?'selected':''}>${esc(name)}</option>`).join('')}`;
  function validSettings(){
    if(!extended())return !draft;
    return Object.entries(numericFields).every(([field,range])=>Number.isFinite(settings[field])&&settings[field]>=range.min&&settings[field]<=range.max&&(field==='cfg'||Number.isSafeInteger(settings[field])))
      &&optionNames('samplers').includes(settings.sampler)&&optionNames('schedulers').includes(settings.scheduler);
  }
  function fixedMatches(){return !draft||!!matchCatalogName(draft.modelName,(selected()?.components||[]).filter(part=>part.kind==='model').map(part=>part.name));}
  function valid(){
    const recipe=selected();
    return stage==='ready'&&connectionReady()&&recipe?.available&&validDimension(width)&&validDimension(height)
      &&(recipe.modelSelection?modelNames().includes(modelName):fixedMatches()||fixedModelAccepted)&&vaeReviewed&&(!vaeName||vaeNames().includes(vaeName))
      &&!(recipe.supportsNegativePrompt===false&&negativePrompt)&&validSettings()
      &&loras.every(row=>row.skip||optionNames('loras').includes(row.name)&&validWeight(row.strengthModel)&&validWeight(row.strengthClip))
      &&(!settingsRequested||configurable())&&(!configurable()||(validOutput()&&(!choices.useRefiner||Number.isFinite(refiner.strength)&&refiner.strength>=0&&refiner.strength<=2)&&(!choices.useUpscale||!!upscaleSize())));
  }
  function close({restoreFocus=true,keepPending=false}={}){
    generation++;bridge.cancel();stage='closed';discovery=null;
    dialog?.close?.();dialog?.remove();dialog=null;
    if(!keepPending){draft=null;pendingOpen=false;initialized=false;resumePending=false;}
    if(restoreFocus&&opener?.isConnected)opener.focus?.();opener=null;
  }
  function notices(){
    if(!draft)return '';
    const codes=new Set(['recipeUnknown','multipleModels','missingModel','missingPrompt','missingSetting','invalidSetting','sourceDimensions','denoiseUnsupported','clipSkipUnsupported','loraWeightsMissing','loraLimit','ambiguousLoraWeights','metadataOnly','localEdits']);
    const items=(draft.notices||[]).filter(notice=>notice.code!=='metadataOnly');
    const list=items.length?`<ul class="comfy-template-notices">${items.map(notice=>`<li>${esc(tr(codes.has(notice.code)?'notice_'+notice.code:'notice_other'))}${[notice.field,notice.name,notice.value].filter(value=>value!==undefined&&value!=='').length?`: ${esc([notice.field,notice.name,notice.value].filter(value=>value!==undefined&&value!=='').join(' · '))}`:''}</li>`).join('')}</ul>`:'';
    return `<section class="comfy-template-source" aria-label="${esc(tr('source'))}"><strong>${esc(tr('source'))}: ${esc(draft.source?.file||draft.name)}</strong><p>${esc(tr('metadataReviewHelp'))}</p>${items.length>3?`<details data-template-source-notices ${sourceNoticesOpen?'open':''}><summary>${esc(tr('sourceNoticeCount',{count:items.length}))}</summary>${list}</details>`:list}</section>`;
  }
  function models(recipe,busy){
    if(recipe.modelSelection)return `<div class="comfy-template-models"><label class="field"><span>${esc(tr('model'))}</span><select data-template-model aria-describedby="comfy-template-checkpoint-help" ${busy?'disabled':''}>${selectedOptions(modelNames(),modelName,'chooseModel')}</select>${draft?.modelName&&!modelName?`<small class="comfy-template-error">${esc(tr('unmatchedModel',{name:draft.modelName}))}</small>`:''}</label><label class="field"><span>${esc(tr('vae'))}</span><select data-template-vae ${busy?'disabled':''}>${!vaeReviewed?`<option value="__unresolved__" selected>${esc(tr('chooseVae'))}</option>`:''}<option value="">${esc(tr('checkpointVae'))}</option>${vaeNames().map(name=>`<option value="${esc(name)}" ${name===vaeName?'selected':''}>${esc(name)}</option>`).join('')}</select>${!vaeReviewed?`<small class="comfy-template-error">${esc(tr('unmatchedModel',{name:draft.vaeName}))}</small>`:''}</label></div><p class="comfy-template-help" id="comfy-template-checkpoint-help">${esc(tr('checkpointHelp',{family:recipe.id==='sd15-checkpoint'?'SD 1.5':'SDXL'}))}</p>`;
    return `<dl class="comfy-template-components">${(recipe.components||[]).map(item=>`<div><dt>${esc(['model','clip','vae'].includes(item.kind)?tr(item.kind):item.label)}</dt><dd title="${esc(item.name||'')}">${esc(item.name||tr('notFound'))}</dd></div>`).join('')}</dl>${!fixedMatches()?`<label class="comfy-template-fixed-model"><input type="checkbox" data-template-fixed-model ${fixedModelAccepted?'checked':''} ${busy?'disabled':''}>${esc(tr('useTemplateModel',{name:draft.modelName||tr('notFound')}))}</label>`:''}`;
  }
  function generationSummary(){return fields.map(field=>settings[field]).some(value=>value!==undefined&&value!=='')?tr('generationSummary',{steps:settings.steps??'—',cfg:settings.cfg??'—',sampler:settings.sampler||'—',scheduler:settings.scheduler||'—'}):tr('recipeDefaults');}
  function samplerFields(busy){
    if(!selected())return '';
    if(!extended())return draft?`<p class="comfy-template-error">${esc(tr('metadataUnavailable'))}</p>${button('nodes','nodes',busy)}`:'';
    return `<details class="comfy-template-advanced" data-template-settings ${settingsOpen?'open':''}><summary><strong>${esc(tr('generationSettings'))}</strong><span data-template-generation-summary>${esc(generationSummary())}</span></summary><div class="comfy-template-generation">${Object.entries(numericFields).map(([field,range])=>`<label class="field"><span>${esc(tr(field))}</span><input type="number" data-template-generation="${field}" min="${range.min}" max="${range.max}" step="${range.step}" value="${Number.isFinite(settings[field])?settings[field]:''}" ${busy?'disabled':''}></label>`).join('')}${['sampler','scheduler'].map(field=>`<label class="field"><span>${esc(tr(field+'Label'))}</span><select data-template-generation="${field}" ${busy?'disabled':''}>${selectedOptions(optionNames(field+'s'),settings[field],'chooseSetting')}</select>${settings[field]&&!optionNames(field+'s').includes(settings[field])?`<small class="comfy-template-error">${esc(tr('unmatchedSetting',{value:settings[field]}))}</small>`:''}</label>`).join('')}</div></details>`;
  }
  function followClip(target,row){row.strengthClip=row.strengthModel;const clip=target.closest?.('.comfy-template-lora-row')?.querySelector?.('[data-template-lora="strengthClip"]');if(clip)clip.value=Number.isFinite(row.strengthClip)?String(row.strengthClip):'';}
  // The app's searchable LoRA picker adds a LoRA, or, for a row read from a picture, swaps that row's file (one pick, then it closes).
  function pickLora(index){
    const recipe=selected(),key=name=>String(name).replaceAll('\\','/').toLowerCase(),swapping=Number.isInteger(index)&&!!loras[index];
    onPickLora({files:optionNames('loras'),single:swapping,model:{label:recipe?.name||'',files:[...(recipe?.modelSelection&&modelName?[modelName]:[]),...(recipe?.components||[]).filter(item=>item.kind==='model'&&item.name).map(item=>item.name)]},
      selected:()=>loras.filter((row,at)=>!swapping||at!==index).map(row=>row.name),
      add:row=>{
        if(!dialog||!optionNames('loras').includes(row?.name)||loras.some((item,at)=>(!swapping||at!==index)&&key(item.name)===key(row.name)))return;
        if(swapping)loras[index].name=row.name;
        else{if(loras.length>=64)return;loras.push({name:row.name,sourceName:'',title:row.displayName||'',sub:[row.version,row.base].filter(Boolean).join(' · '),previewUrl:row.previewUrl||'',strengthModel:1,strengthClip:1,skip:false});}
        paint();
      }});
  }
  function loraFields(busy){
    const names=optionNames('loras'),short=name=>String(name).split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt)$/i,'');
    return `<section class="comfy-template-loras cwt-step" data-step="lora">${loras.some(row=>row.sourceName)?`<p class="comfy-template-help">${esc(tr('loraReviewHelp'))}</p>`:''}${loras.length?'':`<p class="cwt-lora-empty">${esc(tr(names.length?'loraEmpty':'loraNone'))}</p>`}${loras.map((row,index)=>`<div class="comfy-template-lora-row ${row.skip?'skipped':''}">${row.title?`<div class="field cwt-lora-title" title="${esc(row.name)}">${row.previewUrl?`<img src="${esc(row.previewUrl)}" alt="" loading="lazy">`:'<i></i>'}<b>${esc(row.title)}</b>${row.sub?`<small>${esc(row.sub)}</small>`:''}</div>`:onPickLora?`<div class="field cwt-lora-swap"><span>${esc(row.sourceName||tr('lora'))}</span><button type="button" data-template-lora-swap="${index}" title="${esc(row.name||tr('chooseLora'))}" ${busy||row.skip?'disabled':''}>${esc(row.name?short(row.name):tr('chooseLora'))}</button></div>`:`<label class="field"><span>${esc(row.sourceName||tr('lora'))}</span><select data-template-lora="name" data-lora-index="${index}" ${busy||row.skip?'disabled':''}>${selectedOptions(optionNames('loras'),row.name,'chooseLora')}</select></label>`}${['strengthModel','strengthClip'].map(field=>`<label class="field"><span>${esc(tr(field))}</span><input data-template-lora="${field}" data-lora-index="${index}" type="number" min="-20" max="20" step="0.05" value="${Number.isFinite(row[field])?row[field]:''}" ${busy||row.skip?'disabled':''}></label>`).join('')}<label class="comfy-template-skip"><input type="checkbox" data-template-lora="skip" data-lora-index="${index}" ${row.skip?'checked':''} ${busy?'disabled':''}>${esc(tr('skipLora'))}</label>${row.sourceName?'':`<button type="button" class="cwt-lora-remove" data-template-lora-remove="${index}" title="${esc(tr('loraRemove'))}" aria-label="${esc(tr('loraRemove'))}" ${busy?'disabled':''}></button>`}</div>`).join('')}${names.length&&onPickLora?`<button type="button" class="cwt-lora-pick" data-template-lora-pick ${busy?'disabled':''}>${esc(tr('loraAdd'))}</button>`:names.length?`<details class="cwt-drop cwt-lora-add"><summary>${esc(tr('loraAdd'))}</summary><div class="cwt-drop-list"><input type="search" data-template-lora-find placeholder="${esc(tr('loraFind'))}" aria-label="${esc(tr('loraFind'))}">${names.map(name=>`<button type="button" data-template-lora-add="${esc(name)}" title="${esc(name)}" ${busy?'disabled':''}>${esc(short(name))}</button>`).join('')}</div></details>`:''}</section>`;
  }
  function resolutionFields(busy){
    const origin=recommended?.origin;
    const sourceSize=draft?.sourceWidth&&draft?.sourceHeight?`${draft.sourceWidth} × ${draft.sourceHeight}`:'';
    const recommendationLabel=origin==='generation'&&recommended.exact?'recordedResolution':origin==='default'?'defaultResolution':'recommendedResolution';
    return `<div class="comfy-template-resolution"><label class="field"><span>${esc(tr('resolution'))}</span><select data-template-resolution ${busy?'disabled':''}>${recommended?`<option value="recommended" ${resolution()==='recommended'?'selected':''}>${esc(tr(recommendationLabel))} · ${recommended.width} × ${recommended.height}</option>`:''}${resolutions.map(([value,label])=>`<option value="${value}" ${value===resolution()?'selected':''}>${esc(tr(label))} · ${value.replace('x',' × ')}</option>`).join('')}<option value="custom" ${resolution()==='custom'?'selected':''}>${esc(tr('custom'))}</option></select></label>${['width','height'].map(field=>`<label class="field"><span>${esc(tr(field))}</span><input data-template-${field} type="number" min="512" max="2048" step="64" value="${Number.isFinite(field==='width'?width:height)?field==='width'?width:height:''}" aria-describedby="comfy-template-size-help" ${busy?'disabled':''}></label>`).join('')}</div>${sourceSize?`<p class="comfy-template-resolution-source">${esc(tr('sourceResolution',{size:sourceSize}))}${origin==='generation'&&recommended.exact?` · ${esc(tr('recordedSizeHelp',{size:`${recommended.width} × ${recommended.height}`}))}`:origin!=='default'?` · ${esc(tr('recommendedSizeHelp'))}`:''}</p>`:''}<p class="comfy-template-size-help" id="comfy-template-size-help">${esc(tr('sizeHelp'))}</p>`;
  }
  function outputFields(busy){
    const disabled=busy||!configurable(),png=output.format==='png';
    return `<section class="comfy-template-output" aria-labelledby="comfy-template-output-title"><h3 id="comfy-template-output-title">${esc(tr('saveSettings'))}</h3><div class="comfy-template-output-fields"><label class="field"><span>${esc(tr('outputFormat'))}</span><select data-template-output="format" ${disabled?'disabled':''}>${[['png','PNG'],['jpeg','JPG'],['webp','WebP']].map(([value,label])=>`<option value="${value}" ${output.format===value?'selected':''}>${label}</option>`).join('')}</select></label><label class="field"><span>${esc(tr(png?'pngCompression':'imageQuality'))}</span><input data-template-output="${png?'pngCompression':'quality'}" type="number" min="${png?0:1}" max="${png?9:100}" step="1" value="${png?output.pngCompression:output.quality}" ${disabled?'disabled':''}></label><label class="comfy-template-check"><input type="checkbox" data-template-output="embedWorkflow" ${output.embedWorkflow?'checked':''} ${disabled?'disabled':''}><span>${esc(tr('embedWorkflow'))}</span></label></div><p class="comfy-template-help">${esc(tr(png?'pngCompressionHelp':'qualityHelp'))}</p><p class="comfy-template-help" data-template-jpeg-help ${output.format==='jpeg'&&output.embedWorkflow?'':'hidden'}>${esc(tr('jpegWorkflowHelp'))}</p>${configurable()?'':`<div class="comfy-template-recovery"><span class="comfy-template-help">${esc(tr('settingsUnavailable'))}</span>${button('nodes','nodes',busy)}</div>`}</section>`;
  }
  function advancedFields(busy){
    return `<details class="comfy-template-advanced" data-template-advanced ${advancedOpen?'open':''}><summary><strong>${esc(tr('advanced'))}</strong><span data-template-selection-summary>${esc(selectionSummary())}</span></summary><div class="comfy-template-options">${advancedOptions.map(option=>`<div class="comfy-template-option-block"><label class="comfy-template-text-option ${supports(option)?'':'unavailable'}"><input type="checkbox" data-template-option="${option.field}" data-template-${option.id} ${choices[option.field]&&supports(option)?'checked':''} ${busy||!supports(option)?'disabled':''}><span><strong>${esc(tr(option.label))}</strong><small>${esc(tr(supports(option)?option.help:'optionUnavailable'))}</small></span></label>${choices[option.field]&&supports(option)&&option.id==='refiner'?`<div class="comfy-template-process-settings"><label class="field"><span>${esc(tr('polishStrength'))}</span><input data-template-refiner-strength type="number" min="0" max="2" step="0.05" value="${Number.isFinite(refiner.strength)?refiner.strength:''}" ${busy?'disabled':''}></label><p class="comfy-template-help">${esc(tr('polishStrengthHelp'))}</p></div>`:''}${choices[option.field]&&supports(option)&&option.id==='upscale'?`<div class="comfy-template-process-settings"><label class="field"><span>${esc(tr('upscaleTarget'))}</span><select data-template-upscale-target ${busy?'disabled':''}>${['2k','4k'].map(target=>`<option value="${target}" ${upscale.target===target?'selected':''}>${esc(target.toUpperCase())}</option>`).join('')}</select></label><p class="comfy-template-help" data-template-upscale-result></p></div>`:''}</div>`).join('')}</div><p class="comfy-template-flow-help">${esc(tr('advancedFlowHelp'))}</p></details>`;
  }
  function connectionView(){
    if(!['connection','checkingConnection'].includes(stage))return '';
    const waiting=stage==='checkingConnection',key=waiting?'connectionChecking':availability==='noEnvironment'?'connectionMissing':availability==='unsupported'?'connectionUnsupported':availability==='ready'||availability==='checking'?'connectionWaiting':'connectionOffline';
    return `<section class="comfy-template-readiness" role="status"><strong>${esc(tr(key))}</strong><p>${esc(tr(draft?'connectionMetadataHelp':'connectionHelp'))}</p>${waiting?'':`<div class="comfy-template-recovery">${button('launcher','launcher',false,true)}</div>`}</section>`;
  }
  let step='',stepTimer=0;
  function place(){
    if(!dialog?.getBoundingClientRect)return;
    for(const node of dialog.querySelectorAll('.cwt-node'))if(node.dataset.templateStep!==step)node.style.width='';
    const node=step&&dialog.querySelector(`[data-template-step="${step}"]`),tray=step&&dialog.querySelector(`.cwt-step[data-step="${step}"]`);if(!node||!tray)return;
    if(tray.offsetWidth)node.style.width=`${tray.offsetWidth}px`;
    const own=dialog,until=Date.now()+700,tick=()=>{if(dialog!==own||!node.isConnected||!tray.isConnected)return;const frame=own.getBoundingClientRect(),box=node.getBoundingClientRect(),z=pageZoom();tray.style.left=`${(box.left-frame.left)/z}px`;tray.style.bottom=`${(frame.bottom-box.top)/z}px`;if(Date.now()<until&&typeof requestAnimationFrame==='function')requestAnimationFrame(tick);};tick();
  }
  function syncChain(){
    if(!dialog?.querySelector)return;
    if(dialog.dataset)dialog.dataset.step=step;
    if(!dialog.chainBound){dialog.chainBound=true;
      dialog.addEventListener('click',event=>{
        if(event.target===dialog){if(step){step='';syncChain();}else if(!isBusy())close();return;}
        for(const drop of dialog.querySelectorAll('.cwt-drop[open]'))if(!drop.contains(event.target)||event.target.closest?.('[data-template-choice]'))drop.open=false;
        const node=event.target.closest?.('[data-template-step]');if(node){const order=['model','size','prompt','sampler','save'];step=step===node.dataset.templateStep?'':node.dataset.templateStep;dialog.dataset.moving='';clearTimeout(stepTimer);stepTimer=setTimeout(()=>{if(dialog)delete dialog.dataset.moving;},520);syncChain();return;}
        const pick=event.target.closest?.('[data-template-lora-pick]');if(pick&&!pick.disabled&&onPickLora){pickLora();return;}
        const swap=event.target.closest?.('[data-template-lora-swap]');if(swap&&!swap.disabled&&onPickLora){pickLora(Number(swap.dataset.templateLoraSwap));return;}
        const add=event.target.closest?.('[data-template-lora-add]');if(add&&!add.disabled&&loras.length<64){loras.push({name:add.dataset.templateLoraAdd,sourceName:'',strengthModel:1,strengthClip:1,skip:false});paint();return;}
        const gone=event.target.closest?.('[data-template-lora-remove]');if(gone&&!gone.disabled){loras.splice(Number(gone.dataset.templateLoraRemove),1);paint();return;}
        const dice=event.target.closest?.('[data-template-dice]'),seed=dialog.querySelector('[data-template-generation="seed"]');if(dice&&seed&&!seed.disabled){seed.value=String(Math.floor(Math.random()*4294967296));seed.dispatchEvent(new Event('input',{bubbles:true}));seed.dispatchEvent(new Event('change',{bubbles:true}));return;}
        const recipePick=event.target.closest?.('[data-template-recipe-pick]'),select=dialog.querySelector('[data-template-recipe]');if(recipePick&&select&&!recipePick.disabled){select.value=recipePick.dataset.templateRecipePick;select.dispatchEvent(new Event('change',{bubbles:true}));return;}
        const choice=event.target.closest?.('[data-template-choice]');if(choice&&!choice.disabled){const target=choice.closest('[data-template-proxy]')?.previousElementSibling;if(target?.tagName==='SELECT'){target.value=choice.dataset.templateChoice;target.dispatchEvent(new Event('change',{bubbles:true}));queueMicrotask(syncChain);}return;}
        const shape=event.target.closest?.('[data-template-shape]'),sizes=dialog.querySelector('[data-template-resolution]');if(shape&&sizes&&!shape.disabled){sizes.value=shape.dataset.templateShape;sizes.dispatchEvent(new Event('change',{bubbles:true}));}
      });
      dialog.addEventListener('pointerdown',event=>{const label=event.target.closest?.('.comfy-template-resolution .field>span'),input=label?.parentElement?.querySelector('input');if(!input||input.disabled)return;event.preventDefault();const startX=event.clientX,start=Number(input.value)||1024,move=moved=>{const next=Math.min(2048,Math.max(512,start+Math.round((moved.clientX-startX)/8)*64));if(String(next)!==input.value){input.value=String(next);input.dispatchEvent(new Event('input',{bubbles:true}));}},up=()=>{removeEventListener('pointermove',move);removeEventListener('pointerup',up);};addEventListener('pointermove',move);addEventListener('pointerup',up);});
      dialog.addEventListener('input',event=>{const find=event.target;if(find.matches?.('[data-template-lora-find]')){const word=find.value.trim().toLowerCase();for(const item of find.parentElement.querySelectorAll('[data-template-lora-add]'))item.hidden=!!word&&!item.dataset.templateLoraAdd.toLowerCase().includes(word);return;}const slide=event.target;if(!slide.matches?.('[data-template-slide]'))return;const number=slide.previousElementSibling;if(!number||number.disabled)return;number.value=slide.value;number.dispatchEvent(new Event('input',{bubbles:true}));number.dispatchEvent(new Event('change',{bubbles:true}));});
      for(const type of ['input','change'])dialog.addEventListener(type,()=>queueMicrotask(syncChain));
    }
    const q=selector=>dialog.querySelector(selector),set=(key,value,note='')=>{const node=q(`[data-template-step="${key}"]`);if(!node)return;node.setAttribute('aria-pressed',String(step===key));const label=node.querySelector('[data-chain-value]');if(label.textContent!==value){const first=label.textContent==='';label.textContent=value;if(!first&&label.animate)label.animate([{transform:'translateY(8px)',opacity:.2},{transform:'none',opacity:1}],{duration:320,easing:'cubic-bezier(.2,.85,.2,1)'});}node.querySelector('[data-chain-note]').textContent=note;};
    if(!q('[data-template-chain]'))return;
    const recipe=selected(),w=q('[data-template-width]')?.value,h=q('[data-template-height]')?.value,text=(q('[data-template-prompt]')?.value||'').trim(),format=q('[data-template-output="format"]'),sizes=q('[data-template-resolution]');
    set('model',recipe?.name||tr('chooseRecipe'),recipe?tr(recipe.available?'chainReady':'chainMissing'):'');
    {const used=loras.filter(row=>!row.skip).length;set('lora',used?tr('loraCount',{count:used}):tr('loraOff'),'');}
    set('size',w&&h?`${w} × ${h}`:'—',(sizes?.selectedOptions?.[0]?.textContent||'').split(' · ')[0]);
    set('prompt',text?text.slice(0,16)+(text.length>16?'…':''):tr('chainEmpty'),text?'':tr('chainLater'));
    set('sampler',generationSummary(),'');
    set('save',format?.selectedOptions?.[0]?.textContent||'—',q('[data-template-output="embedWorkflow"]')?.checked?tr('embedWorkflow'):'');
    const shapes=q('[data-template-shapes]');
    if(shapes&&sizes){const html=[...sizes.options].map(option=>{const size=option.textContent.match(/(\d+)\s*×\s*(\d+)/);return size?`<button type="button" data-template-shape="${esc(option.value)}" aria-pressed="${option.selected}" ${sizes.disabled?'disabled':''}><i style="width:${Math.round(size[1]/11)}px;height:${Math.round(size[2]/11)}px"></i><span>${size[1]} × ${size[2]}</span><small>${esc(option.textContent.split(' · ')[0])}</small></button>`:'';}).join('');if(shapes.innerHTML!==html)shapes.innerHTML=html;}
    for(const select of dialog.querySelectorAll('select:not([data-template-recipe]):not([data-template-resolution])')){
      select.classList?.add('cwt-native');let proxy=select.nextElementSibling;if(!proxy?.matches?.('[data-template-proxy]')){proxy=document.createElement('div');proxy.setAttribute('data-template-proxy','');select.after(proxy);}
      const options=[...select.options].filter(option=>option.value!==''),long=options.length>5,buttons=options.map(option=>`<button type="button" data-template-choice="${esc(option.value)}" aria-pressed="${option.selected}" ${select.disabled?'disabled':''}>${esc(option.textContent)}</button>`).join('');
      const html=long?`<details class="cwt-drop"><summary>${esc(select.selectedOptions?.[0]?.textContent||'—')}</summary><div class="cwt-drop-list">${buttons}</div></details>`:`<div class="cwt-chips">${buttons}</div>`;
      if(proxy.dataset.html!==html){proxy.dataset.html=html;proxy.innerHTML=html;}
    }
    const slides=[['[data-template-generation="steps"]',1,60,1],['[data-template-generation="cfg"]',0,15,0.1],['[data-template-output="quality"]',1,100,1],['[data-template-output="pngCompression"]',0,9,1],['[data-template-refiner-strength]',0,2,0.05],['[data-template-lora="strengthModel"]',0,2,0.05]];
    for(const [selector,min,max,stepSize] of slides)for(const number of dialog.querySelectorAll(selector)){let slide=number.nextElementSibling;if(!slide?.matches?.('[data-template-slide]')){slide=document.createElement('input');slide.type='range';slide.setAttribute('data-template-slide','');slide.setAttribute('aria-hidden','true');slide.tabIndex=-1;number.after(slide);}const value=Number(number.value);slide.min=String(min);slide.max=String(Math.max(max,Number.isFinite(value)?value:max));slide.step=String(stepSize);slide.disabled=number.disabled;if(Number.isFinite(value)&&Number(slide.value)!==value)slide.value=String(value);slide.style?.setProperty('--p',`${Number.isFinite(value)?Math.round((value-min)/(Number(slide.max)-min)*1000)/10:0}%`);}
    const seedField=q('[data-template-generation="seed"]');if(seedField&&!seedField.nextElementSibling?.matches?.('[data-template-dice]')){const dice=document.createElement('button');dice.type='button';dice.setAttribute('data-template-dice','');dice.title=tr('chainDice');dice.setAttribute('aria-label',tr('chainDice'));dice.innerHTML='<i></i><i></i><i></i><i></i><i></i>';seedField.after(dice);}
    place();
    if(step==='sampler')for(const details of [q('[data-template-settings]'),q('[data-template-advanced]')])if(details&&!details.open)details.open=true;
  }
  function paint(){
    if(!dialog)return;
    advancedOpen=dialog.querySelector('[data-template-advanced]')?.open??advancedOpen;settingsOpen=dialog.querySelector('[data-template-settings]')?.open??settingsOpen;sourceNoticesOpen=dialog.querySelector('[data-template-source-notices]')?.open??sourceNoticesOpen;
    const recipe=selected(),busy=isBusy(),connectionState=['connection','checkingConnection'].includes(stage);
    dialog.innerHTML=`<header><div><h2 id="comfy-template-title">${esc(tr(draft?'metadataTitle':'title'))}</h2><p>${esc(tr('intro'))}</p></div>${button('close','close',busy)}</header><div class="comfy-template-body">${notices()}${connectionView()}${error?`<p class="comfy-template-error" role="alert">${esc(error)}</p>${draft?`<div class="comfy-template-recovery">${button('nodes','nodes')}${button('launcher','launcher')}</div>`:''}`:''}${stage==='checking'?`<p role="status">${esc(tr('checking'))}</p>`:''}
      ${discovery?`<div class="cwt-chain" data-template-chain>${['model','lora','size','prompt','sampler','save'].map(key=>`<button type="button" class="cwt-node" data-template-step="${key}" aria-pressed="${step===key}"><small>${esc(tr('chain_'+key))}</small><b data-chain-value></b><em data-chain-note></em></button>`).join('')}</div><section class="cwt-step" data-step="model"><div class="cwt-chips" data-template-recipes>${discovery.recipes.map(item=>`<button type="button" data-template-recipe-pick="${esc(item.id)}" aria-pressed="${item.id===recipeId}" ${busy?'disabled':''}><i data-ok="${item.available!==false}"></i>${esc(item.name)}</button>`).join('')}</div><label class="field cwt-recipe-select"><span>${esc(tr('recipe'))}</span><select data-template-recipe ${busy?'disabled':''}>${draft?`<option value="">${esc(tr('chooseRecipe'))}</option>`:''}${discovery.recipes.map(item=>`<option value="${esc(item.id)}" ${item.id===recipeId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label>
      ${recipe?`<div class="comfy-template-summary"><span class="comfy-template-state" data-template-model-state></span><span data-template-generation-summary>${esc(generationSummary())}</span></div>${recipe.available?'':`<p class="comfy-template-error">${esc(tr(recipe.reasonCode||'missingHelp'))}</p><div class="comfy-template-recovery">${recipe.reasonCode==='unsupported_runtime'?button('updates','openUpdates',busy):['missing_files','catalog_unavailable'].includes(recipe.reasonCode)?button('models','prepareModels',busy):''}</div>`}${models(recipe,busy)}`:''}
      </section><div class="comfy-template-inputs">${loraFields(busy)}<section class="cwt-step" data-step="size"><div class="cwt-shapes" data-template-shapes></div>${resolutionFields(busy)}</section>
      <div class="comfy-template-prompts cwt-step" data-step="prompt"><label class="field"><span>${esc(tr('prompt'))}</span><textarea data-template-prompt rows="3" maxlength="262144" placeholder="${esc(tr('promptHint'))}" ${busy?'disabled':''}>${esc(prompt)}</textarea></label>${extended()||draft?`<label class="field"><span>${esc(tr('negativePrompt'))}</span><textarea data-template-negative rows="3" maxlength="262144" ${busy?'disabled':''}>${esc(negativePrompt)}</textarea>${recipe?.supportsNegativePrompt===false?`<small data-template-negative-help></small>`:''}</label>`:''}</div>
      <section class="cwt-step" data-step="sampler">${samplerFields(busy)}${advancedFields(busy)}</section><section class="cwt-step" data-step="save">${outputFields(busy)}</section></div><p class="comfy-template-help">${esc(tr('outputHelp'))}</p>`:''}${busy?`<p role="status">${esc(tr(stage==='preparing'?'connectionChecking':'opening'))}</p>`:''}</div><footer>${button('refresh',connectionState?'connectionRetry':'refresh',busy||stage==='checking'||stage==='checkingConnection')}${connectionState?'':button('create','create',!valid(),true)}</footer>`;
    updateState();syncChain();
  }
  function show(){
    if(dialog){dialog.focus?.();return;}if(!host?.isConnected)return;
    pendingOpen=false;resumePending=false;opener=document.activeElement;dialog=document.createElement('dialog');dialog.className='comfy-template-dialog';dialog.setAttribute('aria-labelledby','comfy-template-title');host.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(step){step='';syncChain();return;}if(!isBusy())close();});dialog.dataset.fresh='';setTimeout(()=>{if(dialog)delete dialog.dataset.fresh;},1100);step='';paint();dialog.showModal?.();void refresh();
  }
  function fail(failure,uncertain=false){error=uncertain&&failure.code==='bridge-unavailable'?tr('unconfirmed'):['stale-catalog','stale-session'].includes(failure.code)?tr('stale'):failure.code==='bridge-unavailable'?tr('unavailable'):failure.message||tr('failed');stage='error';paint();}
  function waitForConnection(){bridge.cancel();discovery=null;error='';stage='connection';paint();}
  async function checkConnection(own){
    let value;try{value=await onCheck();}catch{value='offline';}
    if(own!==generation||!dialog)return false;
    availabilityKnown=true;availability=['ready','offline','stale','noEnvironment','unsupported','checking'].includes(value)?value:'offline';
    if(!connectionReady()){waitForConnection();return false;}return true;
  }
  async function reportFailure(failure,own,uncertain=false){
    if(onCheck){if(!await checkConnection(own))return;}
    if(own===generation&&dialog)fail(failure,uncertain);
  }
  function initializeRecipe({fromDraft=false}={}){
    const defaults=selected()?.defaults||{};width=defaults.width??1024;height=defaults.height??1024;settings=Object.fromEntries(fields.filter(field=>Object.hasOwn(defaults,field)).map(field=>[field,defaults[field]]));modelName='';vaeName='';fixedModelAccepted=false;vaeReviewed=true;
    recommended=recommendWorkflowResolution({...(fromDraft?{sourceWidth:draft.sourceWidth,sourceHeight:draft.sourceHeight,width:draft.width,height:draft.height,dimensionsOrigin:draft.dimensionsOrigin}: {}),recipeId,defaultWidth:width,defaultHeight:height});
    if(recommended){width=recommended.width;height=recommended.height;}
    if(fromDraft){settings={...settings,...draft.generation};modelName=matchCatalogName(draft.modelName,modelNames());vaeName=matchCatalogName(draft.vaeName,vaeNames());vaeReviewed=!draft.vaeName||!!vaeName||!selected()?.modelSelection;}
    normalizeChoices();
  }
  async function refresh(){
    if(!dialog||isBusy())return;
    const own=++generation;bridge.cancel();stage=onCheck?'checkingConnection':'checking';error='';discovery=null;paint();
    if(onCheck&&!await checkConnection(own))return;
    if(!connectionReady()){waitForConnection();return;}
    if(onCheck&&!frame){waitForConnection();return;}
    if(!frame){fail({message:tr(availability==='noEnvironment'?'noEnvironment':'offline')});return;}
    stage='checking';paint();
    try{
      const data=await bridge.request('discover');if(own!==generation)return;
      if(typeof data?.sessionId!=='string'||!data.sessionId||typeof data.catalogToken!=='string'||!data.catalogToken||!Array.isArray(data.recipes)||!data.recipes.length||data.recipes.some(item=>!item||typeof item.id!=='string'||!item.id||typeof item.name!=='string'||!item.name||typeof item.available!=='boolean'||!Number.isInteger(item.nodeCount)||item.nodeCount<1||item.nodeCount>64||advancedOptions.some(option=>item[option.capability]!==undefined&&typeof item[option.capability]!=='boolean')||!Array.isArray(item.components)||item.components.some(part=>!part||typeof part.label!=='string'||typeof part.name!=='string')||item.modelSelection!==undefined&&typeof item.modelSelection!=='boolean'||item.modelChoices!==undefined&&!strings(item.modelChoices)||item.vaeChoices!==undefined&&!strings(item.vaeChoices)||item.defaults!==undefined&&!plain(item.defaults)||item.settingsVersion!==undefined&&(!Number.isInteger(item.settingsVersion)||item.settingsVersion<1))||new Set(data.recipes.map(item=>item.id)).size!==data.recipes.length||data.options!==undefined&&(!plain(data.options)||['loras','samplers','schedulers','vaes'].some(key=>data.options[key]!==undefined&&!strings(data.options[key]))))throw new Error(tr('unavailable'));
      discovery=data;
      if(!initialized){recipeId=draft?(data.recipes.some(item=>item.id===draft.recipeId)?draft.recipeId:''):data.recipes[0].id;initializeRecipe({fromDraft:!!draft});if(draft){prompt=draft.prompt;negativePrompt=draft.negativePrompt;loras=draft.loras.map(row=>({...row,name:matchCatalogName(row.name||row.sourceName,optionNames('loras')),skip:false}));}initialized=true;}
      else{if(!data.recipes.some(item=>item.id===recipeId))recipeId='';normalizeChoices();}
      stage='ready';paint();
    }catch(failure){if(own===generation&&failure.name!=='AbortError')await reportFailure(failure,own);}
  }
  async function create(){
    if(!valid())return;
    const own=generation,context=discovery,recipe=selected();
    if(onCheck){stage='preparing';paint();if(!await checkConnection(own))return;if(!frame){waitForConnection();return;}}
    const requestedOptions=Object.fromEntries(advancedOptions.map(option=>[option.field,choices[option.field]&&supports(option)]));
    const expectedNodeCount=recipe.nodeCount+Object.values(requestedOptions).filter(Boolean).length;
    const configured=configurable();
    const payload={sessionId:context.sessionId,catalogToken:context.catalogToken,recipeId,width,height,prompt,...requestedOptions,...(configured?{output:{...output},...(requestedOptions.useRefiner?{refiner:{...refiner}}:{}),...(requestedOptions.useUpscale?{upscale:{...upscale}}:{})}:{}),...(extended()?{negativePrompt,generation:{...settings},loras:loras.filter(row=>!row.skip).map(({name,strengthModel,strengthClip})=>({name,strengthModel,strengthClip})),...(recipe.modelSelection?{modelName,vaeName}:{})}:{})};
    stage='opening';error='';paint();
    try{
      const result=await bridge.request('apply',payload);if(own!==generation)return;
      const matchingOptions=advancedOptions.every(option=>result?.[option.field]===requestedOptions[option.field]||(!recipe[option.capability]&&!requestedOptions[option.field]&&result?.[option.field]===undefined));
      const size=requestedOptions.useUpscale?upscaleSize():null;
      const matchingSettings=!configured||(result.settingsVersion===1&&Object.keys(output).every(key=>result.output?.[key]===output[key])&&(requestedOptions.useRefiner?Object.keys(refiner).every(key=>result.refiner?.[key]===refiner[key]):result.refiner===null)&&(requestedOptions.useUpscale?result.upscale?.target===upscale.target&&result.upscale?.width===size?.width&&result.upscale?.height===size?.height:result.upscale===null));
      if(result?.sessionId!==context.sessionId||result.catalogToken!==context.catalogToken||result.recipeId!==recipeId||!matchingOptions||!matchingSettings||result.status!=='created'||typeof result.workflowName!=='string'||!result.workflowName.trim()||!Number.isInteger(result.nodeCount)||result.nodeCount!==expectedNodeCount)throw new Error(tr('unconfirmed'));
      close();toast(tr('created',{name:result.workflowName}));
    }catch(failure){if(own===generation&&failure.name!=='AbortError')await reportFailure(failure,own,true);}
  }
  function setFrame(next){
    if(frame===next)return;
    const wasOpening=stage==='opening';generation++;bridge.cancel();frameEvents?.abort();frame=next;
    if(!frame){bridge.disconnect();if(dialog){if(wasOpening)fail({message:tr('unconfirmed')});else if(availabilityKnown)waitForConnection();else fail({message:tr('offline')});}return;}
    const ready=()=>{if(pendingOpen)show();else if(dialog&&stage==='checking')void refresh();};
    bridge.connect(frame,ready);frameEvents=new AbortController();
    frame.addEventListener('load',()=>{const opening=stage==='opening';generation++;bridge.cancel();bridge.connect(frame,ready);if(pendingOpen)show();else if(dialog){if(opening)fail({message:tr('unconfirmed')});else void refresh();}},{signal:frameEvents.signal});
    if(pendingOpen)show();else if(dialog){if(wasOpening)fail({message:tr('unconfirmed')});else void refresh();}
  }
  function openPreparation(destination){
    const bundleId=({'krea2-turbo':'krea2','qwen-image-2.1':'qwen-image-2.1','sd15-checkpoint':'sd15','sdxl-checkpoint':'sdxl'})[recipeId]||selected()?.modelHubBundleId||'';
    resumeDestination=destination;resumePending=true;pendingOpen=true;close({restoreFocus:false,keepPending:true});
    if(destination==='models')onModels({bundleId,recipeId});else if(destination==='updates')onUpdates();else onLauncher();
  }
  function unmount(){const keepPending=resumePending||!host&&pendingOpen;close({restoreFocus:false,keepPending});events?.abort();frameEvents?.abort();bridge.disconnect();host=null;frame=null;}
  function mount(element){
    unmount();host=element;events=new AbortController();
    host?.addEventListener('click',event=>{const action=event.target.closest('[data-workflow-template]')?.dataset.workflowTemplate;if(isBusy())return;if(action==='close')close();if(action==='refresh')void refresh();if(action==='create')void create();if(action==='launcher')openPreparation('launcher');if(action==='models')openPreparation('models');if(action==='updates')openPreparation('updates');if(action==='nodes'){const own=generation;void Promise.resolve(onNodes()).then(ready=>{if(ready&&own===generation&&dialog)void refresh();}).catch(failure=>{if(own===generation&&dialog)fail(failure);});}},{signal:events.signal});
    host?.addEventListener('change',event=>{
      if(isBusy())return;const target=event.target;
      if(target.matches('[data-template-recipe]')){const changed=recipeId!==target.value;recipeId=target.value;if(changed)initializeRecipe({fromDraft:!!draft});normalizeChoices();paint();dialog?.querySelector('[data-template-recipe]')?.focus();}
      if(target.matches('[data-template-model]'))modelName=target.value;
      if(target.matches('[data-template-vae]')){vaeName=target.value;vaeReviewed=target.value!=='__unresolved__';}
      if(target.matches('[data-template-fixed-model]'))fixedModelAccepted=target.checked;
      if(target.matches('[data-template-generation]'))settings[target.dataset.templateGeneration]=Object.hasOwn(numericFields,target.dataset.templateGeneration)?target.valueAsNumber:target.value;
      if(target.matches('[data-template-resolution]')){if(target.value==='recommended'&&recommended){width=recommended.width;height=recommended.height;}else if(resolutions.some(([value])=>value===target.value)){[width,height]=target.value.split('x').map(Number);}dialog.querySelector('[data-template-width]').value=width;dialog.querySelector('[data-template-height]').value=height;}
      if(target.matches('[data-template-output]')&&configurable()){settingsRequested=true;const field=target.dataset.templateOutput;output[field]=field==='embedWorkflow'?target.checked:field==='format'?target.value:target.valueAsNumber;if(field==='format'){paint();dialog?.querySelector('[data-template-output="format"]')?.focus();}}
      if(target.matches('[data-template-refiner-strength]'))refiner.strength=target.valueAsNumber;
      if(target.matches('[data-template-upscale-target]'))upscale.target=target.value;
      if(target.matches('[data-template-option]')){const option=advancedOptions.find(item=>item.field===target.dataset.templateOption);if(option&&supports(option)){choices[option.field]=target.checked;if(option.id!=='multiline')settingsRequested=true;if(option.id==='upscale'&&target.checked&&!upscaleSize())upscale.target='4k';paint();dialog?.querySelector(`[data-template-option="${option.field}"]`)?.focus();}}
      if(target.matches('[data-template-lora]')){const row=loras[Number(target.dataset.loraIndex)],field=target.dataset.templateLora;if(row){row[field]=field==='skip'?target.checked:field==='name'?target.value:target.valueAsNumber;if(field==='strengthModel')followClip(target,row);if(field==='skip')paint();}}
      updateState();
    },{signal:events.signal});
    host?.addEventListener('input',event=>{
      if(isBusy())return;const target=event.target;
      if(target.matches('[data-template-prompt]'))prompt=target.value;if(target.matches('[data-template-negative]'))negativePrompt=target.value;
      if(target.matches('[data-template-width],[data-template-height]')){if(target.matches('[data-template-width]'))width=target.valueAsNumber;else height=target.valueAsNumber;dialog.querySelector('[data-template-resolution]').value=resolution();}
      if(target.matches('[data-template-generation]')&&Object.hasOwn(numericFields,target.dataset.templateGeneration))settings[target.dataset.templateGeneration]=target.valueAsNumber;
      if(target.matches('[data-template-output="quality"],[data-template-output="pngCompression"]')&&configurable()){settingsRequested=true;output[target.dataset.templateOutput]=target.valueAsNumber;}
      if(target.matches('[data-template-refiner-strength]'))refiner.strength=target.valueAsNumber;
      if(target.matches('[data-template-upscale-target]'))upscale.target=target.value;
      if(target.matches('[data-template-lora="strengthModel"],[data-template-lora="strengthClip"]')){const row=loras[Number(target.dataset.loraIndex)];if(row){row[target.dataset.templateLora]=target.valueAsNumber;if(target.dataset.templateLora==='strengthModel')followClip(target,row);}}
      updateState();
    },{signal:events.signal});
    if(pendingOpen)show();
  }
  function updateState(){
    if(!dialog)return;
    const recipe=selected(),modelState=dialog.querySelector('[data-template-model-state]');
    if(modelState){const chosen=recipe?.available&&(!recipe.modelSelection||modelNames().includes(modelName));modelState.classList.toggle('ready',!!chosen);modelState.textContent=tr(!recipe?.available?'missing':recipe.modelSelection?chosen?'modelSelected':'catalogChooseModel':'ready');}
    const negativeHelp=dialog.querySelector('[data-template-negative-help]');
    if(negativeHelp){negativeHelp.className=negativePrompt?'comfy-template-error':'muted';negativeHelp.textContent=tr(negativePrompt?'negativeUnsupported':'negativeUnused');}
    dialog.querySelector('[data-template-width]')?.setAttribute('aria-invalid',String(!validDimension(width)));dialog.querySelector('[data-template-height]')?.setAttribute('aria-invalid',String(!validDimension(height)));
    dialog.querySelector('#comfy-template-size-help')?.classList.toggle('comfy-template-error',!validDimension(width)||!validDimension(height));
    const jpegHelp=dialog.querySelector('[data-template-jpeg-help]');if(jpegHelp)jpegHelp.hidden=output.format!=='jpeg'||!output.embedWorkflow;
    const quality=dialog.querySelector('[data-template-output="quality"],[data-template-output="pngCompression"]');quality?.setAttribute('aria-invalid',String(!validOutput()));
    dialog.querySelector('[data-template-refiner-strength]')?.setAttribute('aria-invalid',String(!Number.isFinite(refiner.strength)||refiner.strength<0||refiner.strength>2));
    const targetSelect=dialog.querySelector('[data-template-upscale-target]');
    if(targetSelect){for(const option of targetSelect.options){const size=validDimension(width)&&validDimension(height)?workflowUpscaleDimensions(width,height,option.value):null;option.disabled=!size;option.textContent=size?`${option.value.toUpperCase()} · ${size.width} × ${size.height}`:tr('upscaleNotLarger',{target:option.value.toUpperCase()});}targetSelect.value=upscale.target;targetSelect.setAttribute('aria-invalid',String(!upscaleSize()));}
    const upscaleResult=dialog.querySelector('[data-template-upscale-result]');if(upscaleResult){const size=upscaleSize();upscaleResult.classList.toggle('comfy-template-error',!size);upscaleResult.textContent=size?tr('upscaleSizeHelp',{width:size.width,height:size.height,longEdge:size.longEdge}):tr('upscaleInvalid');}
    const createButton=dialog.querySelector('[data-workflow-template="create"]');if(createButton)createButton.disabled=!valid();
    for(const summary of dialog.querySelectorAll('[data-template-generation-summary]'))summary.textContent=generationSummary();
  }
  function openFromMetadata(value){
    if(isBusy()){toast(tr('busy'));return false;}
    if(!plain(value)||value.version!==1||typeof value.prompt!=='string'||typeof value.negativePrompt!=='string'||!Array.isArray(value.loras)){toast(tr('invalidMetadata'));return false;}
    let copy;try{copy=JSON.parse(JSON.stringify(value));}catch{toast(tr('invalidMetadata'));return false;}
    close({restoreFocus:false});draft=copy;pendingOpen=true;initialized=false;settingsOpen=true;advancedOpen=false;sourceNoticesOpen=false;loras=[];resetOutput();for(const key of Object.keys(choices))choices[key]=false;
    if(host?.isConnected)show();return true;
  }
  function open(value){if(value!==undefined)return openFromMetadata(value);if(dialog){show();return;}draft=null;pendingOpen=false;initialized=false;prompt='';negativePrompt='';loras=[];settingsOpen=false;advancedOpen=false;resetOutput();for(const key of Object.keys(choices))choices[key]=false;show();}
  function setAvailability(value){
    const previous=availability;availability=value;availabilityKnown=true;
    if(!dialog)return;
    if(value!=='ready'&&['ready','checking','error'].includes(stage)){generation++;waitForConnection();}
    else if(value==='ready'&&previous!=='ready'&&stage==='connection'&&frame)void refresh();
    else if(stage==='connection')paint();
  }
  return {mount,unmount,setFrame,open,openFromMetadata,refresh,create,setAvailability,getResumeInfo(){return resumePending?{name:draft?.source?.file||draft?.name||'',...(resumeDestination==='launcher'?{}:{destination:resumeDestination})}:null;},clearResume(){close({restoreFocus:false});}};
}
