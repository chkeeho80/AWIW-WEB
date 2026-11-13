import {createVideoEditComparison} from './edit-video-comparison.js';
import {workEscape as esc,paintComposerWorkbar} from './composer-workbar.js';
import {renderComposerWorkbar} from './composer-workbar.js';
import {renderComposerIconButton,renderComposerIconLink} from './composer-controls.js';
import {paintComposerExecution} from './composer-execution.js';
import {bindComposerRecentThumbnails} from './composer-recent.js';
import {bindComposerSplitters} from './composer-regions.js';
import {createImageEditSourcePicker} from './image-edit-source-picker.js';
import {createFolderPicker} from './folder-picker.js';
import {modelHubTarget} from './composer-hints.js';
import {createProductionMediaPreview} from './production-media-preview.js';
import {createVideoEditPreview} from './edit-video-preview.js';
import {createVideoEditTimeline} from './edit-video-timeline.js';
import {videoEditControlValue,videoEditControlDisplay,syncVideoEditControls} from './edit-video-controls.js';
import {createEditVideoUpscale,renderEditVideoUpscale,renderEditVideoUpscaleActions,videoEditUpscaleStatus,videoEditUpscaleWithDefaults} from './edit-video-upscale.js';
import {createVideoEditHistory,videoEditIdentifier,videoEditFingerprint,videoEditRenderFingerprint,videoEditMediaUrl,setVideoEditField,changeVideoEditCaption,videoEditCaptionCues} from './edit-video-state.js';
import {renderVideoEditWorkspace,renderVideoEditDialogs,renderVideoEditSavedRows,renderVideoEditCaptionList,renderVideoEditSourceButton,renderVideoEditSourceActions,videoEditSummaryRows,renderVideoEditPreviewReceipt,videoEditResultState,editVideoText as tr} from './edit-video-view.js';

const STORAGE='awiw.edit.video.v1',ROOT='/api/edit-video',copy=value=>JSON.parse(JSON.stringify(value));
const running=job=>['queued','running','stopping'].includes(job?.status);
const terminal=job=>['succeeded','failed','canceled'].includes(job?.status);
const id=()=>globalThis.crypto.randomUUID();
const button=(action,label,attributes='')=>'<button class="button" type="button" data-ev-action="'+action+'" '+attributes+'>'+esc(label)+'</button>';

/** The UI uses the same source/work/render owners as MCP. Browser editing aids
 * are separate from immutable FFmpeg preview/export results. */
export function createVideoEditor({icon=()=>'',toast=()=>{},navigate=()=>{},fetcher=(...args)=>fetch(...args),storage,pollMs=1800,folderPicker}={}){
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{}
  let retained={};try{retained=JSON.parse(storage?.getItem(STORAGE)||'{}')||{};}catch{}
  let host=null,events=null,requests=null,epoch=0,loadSerial=0,saveTimer=null,pollTimer=null,savePromise=null,uploadController=null,uploadIdActive='',pickerTarget=null,pendingAsset=null,region=null,mediaKey='',recentCleanup=null,deleteId='',matchSerial=0,matchController=null,livePreview=null,timeline=null,entryInitialized=false;
  const details=new Map(),history=createVideoEditHistory();
  let waveformController=null,waveformKey='',waveformSerial=0;
  let upscaleKey='',upscaleMounted=false,admission=null;
  const state={work:null,draft:null,works:[],trash:[],tabs:[],capabilities:null,loading:false,dirty:false,saving:false,error:'',conflict:false,importing:false,importPercent:0,job:null,jobSettings:'',compare:'edit',tool:'arrange',panel:'source',subtools:{frame:'frame',text:'title'},selectedCue:-1,creatingCaption:false,collapsed:false,caption:{start:0,end:2,text:''},reference:null,logo:null,matchSourceTime:0,matchReferenceTime:0,matching:false,proposal:null,previewStart:0,previewDuration:4,folder:typeof retained.folder==='string'?retained.folder:'',history,recovery:null,waveform:null};
  let opened=(retained.opened||[]).filter(videoEditIdentifier).slice(-16),cache=retained.drafts&&typeof retained.drafts==='object'?retained.drafts:{},jobs=retained.jobs&&typeof retained.jobs==='object'?retained.jobs:{};
  const upscaler=createEditVideoUpscale({fetcher,onStatus:next=>{
    if(!host||!upscaleMounted)return;
    state.upscaleCatalog=next.catalog;state.upscaleLoading=next.loading;state.upscaleError=next.error;state.upscaleEnvironmentId=next.environmentId;
    if(state.draft?.upscale?.environmentId===next.environmentId){const selection=videoEditUpscaleWithDefaults(state.draft.upscale,next.catalog),before=videoEditFingerprint(state.draft.upscale);state.draft.upscale=selection;if(selection.enabled&&before!==videoEditFingerprint(selection)){changed('upscale-defaults');return;}}
    patch();
  }});
  const outputPicker=folderPicker||createFolderPicker({icon});
  const current=own=>host&&epoch===own;
  const workCurrent=(own,workId)=>current(own)&&state.work?.id===workId;
  const hasSource=()=>Boolean(state.work?.sourceId&&state.work?.source?.id);
  // This shape only lets existing controls describe an absent source. Its empty
  // identity is never submitted, probed, rendered, or treated as real media.
  const emptySource=()=>({id:'',name:'',url:'',width:0,height:0,duration:0,fps:0,hasAudio:false});
  const presentWork=work=>({...work,source:work.source||emptySource()});
  const draftSettings=settings=>({...copy(settings),upscale:{...copy(state.capabilities?.defaults?.upscale||{}),...copy(settings.upscale||{})}});
  async function ensureUpscale(force=false){
    if(!state.draft||!host)return;
    const own=epoch,workId=state.work?.id;
    if(!Array.isArray(state.upscaleEnvironments)){
      try{const response=await fetcher('/api/comfy/environments',{signal:requests?.signal}),value=await response.json();if(!response.ok||!Array.isArray(value.items))throw new Error(tr('upscaleUnavailable'));if(!workCurrent(own,workId))return;state.upscaleEnvironments=value.items.filter(item=>videoEditIdentifier(item.id)).map(item=>({id:item.id,name:String(item.name||item.id),defaultForNewWork:item.defaultForNewWork===true}));}
      catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.upscaleError=tr('upscaleUnavailable');patchUpscale();}return;}
    }
    if(!workCurrent(own,workId))return;
    state.draft.upscale=videoEditUpscaleWithDefaults(state.draft.upscale);
    if(!state.draft.upscale.environmentId&&(state.panel==='upscale'||state.draft.upscale.enabled))state.draft.upscale.environmentId=state.upscaleEnvironments?.find(item=>item.defaultForNewWork)?.id||'';
    const environmentId=state.draft.upscale.environmentId;
    if(environmentId&&(force||upscaleKey!==environmentId)){upscaleKey=environmentId;await upscaler.load(environmentId);}
    else patchUpscale();
  }
  function patchUpscale(){
    const slot=host?.querySelector('[data-ev-upscale-controls]');if(!slot||!state.draft)return;
    const active=host.ownerDocument.activeElement;if(slot.contains(active)&&active?.type==='range'){const output=active.closest('label')?.querySelector('output');if(output)output.textContent=Math.round(state.draft.upscale.strength*100)+'%';return;}
    const open=slot.querySelector('details[open]')!==null,markup=renderEditVideoUpscale(state);
    if(slot.innerHTML!==markup){slot.innerHTML=markup;if(open){const details=slot.querySelector('details');if(details)details.open=true;}}
    slot.hidden=state.panel!=='upscale';
  }
  function updateWaveform(){
    const source=state.work?.source,key=source?.id?source.id+':'+source.revision:'';
    if(key===waveformKey)return;
    waveformController?.abort();waveformController=null;waveformKey=key;const serial=++waveformSerial;
    state.waveform={state:source?.hasAudio?'loading':'unavailable',sourceId:source?.id||'',sourceRevision:source?.revision||''};
    if(!source?.id||!source.hasAudio)return;
    const controller=new AbortController(),own=epoch,workId=state.work.id;waveformController=controller;
    void api('/sources/'+encodeURIComponent(source.id)+'/waveform?bins=160',{signal:controller.signal}).then(value=>{
      if(!workCurrent(own,workId)||serial!==waveformSerial||controller.signal.aborted)return;
      if(value.sourceId!==source.id||value.sourceRevision!==source.revision||!Array.isArray(value.peaks)||value.peaks.length>512||!value.peaks.length||value.peaks.some(peak=>!Number.isFinite(peak)||peak<0||peak>1)||!Number.isFinite(value.duration)||value.duration<=0)throw new Error('Invalid waveform');
      state.waveform={...value,state:'ready'};timeline?.update();
    }).catch(()=>{if(workCurrent(own,workId)&&serial===waveformSerial&&!controller.signal.aborted){state.waveform={state:'unavailable',sourceId:source.id,sourceRevision:source.revision};timeline?.update();}}).finally(()=>{if(waveformController===controller)waveformController=null;});
  }
  function blankWork(){
    if(!state.capabilities?.defaults)return;
    if(state.work?.transient){opened=opened.filter(key=>key!==state.work.id);delete cache[state.work.id];}
    invalidateMatch();clearTimeout(pollTimer);loadSerial++;
    state.work={id:'evd_'+id(),name:tr('newWork'),revision:0,sourceId:null,source:emptySource(),settings:copy(state.capabilities.defaults),transient:true};
    Object.assign(state,{draft:draftSettings(state.work.settings),dirty:false,saving:false,loading:false,error:'',conflict:false,recovery:null,reference:null,logo:null,job:null,jobSettings:'',compare:'edit',tool:'arrange',panel:'source',selectedCue:-1,creatingCaption:false,caption:{start:0,end:2,text:''},proposal:null});updateWaveform();
    history.reset(state.draft);opened.push(state.work.id);syncTabs();
  }
  function invalidateMatch(){matchSerial++;matchController?.abort();matchController=null;state.matching=false;state.proposal=null;}
  const store=()=>{
    if(state.work&&state.dirty)cache[state.work.id]={revision:state.work.revision,name:state.work.name,settings:copy(state.draft),...(state.work.transient?{transient:true}:{})};
    else if(state.work)delete cache[state.work.id];
    const entries=Object.entries(cache).slice(-32);
    try{storage?.setItem(STORAGE,JSON.stringify({opened:opened.filter(key=>key!==state.work?.id||!state.work?.transient||state.dirty),collapsed:state.collapsed,folder:state.folder,drafts:Object.fromEntries(entries),jobs}));}catch{/* Server saves remain available when browser storage is full. */}
  };
  const mediaViewer=createProductionMediaPreview({getRoot:()=>host,labels:key=>({preview:tr('viewLarger'),close:tr('closePreview'),error:tr('mediaError')})[key]});
  const videoPicker=createImageEditSourcePicker({icon,fetcher,assetsOnly:true,assetMediaType:'video',getMessage:key=>({assetsTitle:tr('assets'),assetsDescription:tr('videoAssetsHelp'),choose:tr('chooseSource'),search:tr('searchVideos'),loading:tr('loadingVideos'),choosing:tr('openingVideo'),reading:tr('openingVideo'),empty:tr('noVideos'),noMatches:tr('noMatchingVideos'),pageEmpty:tr('noAvailableVideos'),loadFailed:tr('videoLoadFailed'),openFailed:tr('videoOpenFailed')})[key],
    onChoose:async value=>{const target=pickerTarget;if(!target||!workCurrentOrHome(target))return false;return importAsset(value.assetId,target.purpose);}});
  const logoPicker=createImageEditSourcePicker({icon,fetcher,assetsOnly:true,getMessage:key=>({assetsTitle:tr('logoAssets'),assetsDescription:tr('logoAssetsHelp'),choose:tr('useLogo')})[key],onChoose:async value=>{const target=pickerTarget;if(!target||!workCurrentOrHome(target))return false;return importLogo({assetId:value.assetId});}});
  function workCurrentOrHome(target){return current(target.epoch)&&(state.work?.id||'')===target.workId;}
  async function api(path,{method='GET',body,signal=requests?.signal}={}){
    const response=await fetcher(ROOT+path,{method,signal,headers:{Accept:'application/json',...(body!==undefined?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    const value=await response.json();if(!response.ok)throw Object.assign(new Error(value?.error?.message||tr('error')),{status:response.status,code:value?.error?.code});return value;
  }
  function stoppedMedia(){
    livePreview?.destroy();livePreview=null;
    for(const player of host?.querySelectorAll('.ev-video-stage video')||[])try{player.pause();player.removeAttribute('src');player.load();}catch{}
    mediaKey='';
  }
  function rememberDetails(){for(const item of host?.querySelectorAll('[data-ev-section]')||[])details.set(item.dataset.evSection,item.open);}
  function paint(){
    if(!host)return;rememberDetails();const scroll=host.querySelector('.ev-settings-scroll')?.scrollTop||0;
    host.classList.remove('composer-start-host');
    region?.dispose();region=null;timeline?.destroy();timeline=null;recentCleanup?.();recentCleanup=null;videoPicker.unmount();logoPicker.unmount();mediaViewer.close();stoppedMedia();
    host.innerHTML=renderVideoEditWorkspace(state)+renderVideoEditDialogs(state)+
      '<input type="file" data-ev-video-file accept="video/*,.mp4,.mov,.mkv,.webm,.m4v" hidden><input type="file" data-ev-logo-file accept="image/png,image/jpeg,image/webp" hidden><input type="file" data-ev-srt-file accept=".srt,text/plain" hidden>';
    for(const item of host.querySelectorAll('[data-ev-section]'))if(details.has(item.dataset.evSection))item.open=details.get(item.dataset.evSection);
    const settings=host.querySelector('.ev-settings-scroll');if(settings)settings.scrollTop=scroll;
    videoPicker.mount(host);logoPicker.mount(host);
    recentCleanup=bindComposerRecentThumbnails(host,{signal:events.signal});
    const layout=host.querySelector('[data-ev-layout]');
    if(layout)region=bindComposerSplitters(layout,{key:'awiw.edit.video.panels',splitters:[{selector:'[data-ev-splitter]',panel:'[data-ev-settings]',variable:'--ev-settings-width',min:300,max:480,maxRatio:.38,isCollapsed:()=>state.collapsed,preservePreferredWidth:true}]});
    const timelineHost=host.querySelector('[data-ev-timeline]'),timelineWorkId=state.work?.id;if(timelineHost&&hasSource())timeline=createVideoEditTimeline({host:timelineHost,getState:()=>({source:state.work.source,settings:state.draft,currentTime:sourceTime(),disabled:state.loading||state.importing||state.conflict,selectedCue:state.selectedCue,waveform:state.waveform}),onSeek:seekSourceTime,onCaption:selectCaption,labels:tr,onTrim:(parts,{phase,key})=>{
      if(state.work?.id!==timelineWorkId)return;
      clearTimeout(saveTimer);state.draft.trim={...parts};state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);syncFields();
      if(phase==='commit')changed(key);else if(phase==='cancel'){store();if(state.dirty&&!state.conflict)saveTimer=setTimeout(()=>void flush(),700);patch();}else livePreview?.update();
    }});
    else if(timelineHost)timelineHost.innerHTML='<section class="ev-timeline" aria-label="'+esc(tr('timeline'))+'"><header class="ev-timeline-header"><strong>'+esc(tr('timeline'))+'</strong></header></section>';
    patch();
  }
  function patchToolbar(){
    const container=host?.querySelector('[data-composer-workbar]')?.parentElement;if(!container)return;
    const tool=(action,iconName,label,disabled=false)=>renderComposerIconButton({icon:iconName,label,disabled,attributes:'data-ev-action="'+action+'"',className:'composer-control-bare'});
    const toolbar=renderComposerWorkbar({kind:'edit-video',tabs:state.tabs,activeId:state.work?.id||'',newAttributes:'data-ev-action="new"',openAttributes:'data-ev-action="open"',
      tabAttributes:key=>'data-ev-action="open-work" data-ev-id="'+esc(key)+'"',closeAttributes:key=>'data-ev-action="close-work" data-ev-id="'+esc(key)+'"',
      toolsHtml:state.work?tool('undo','undo-2',tr('undo'),!history.canUndo)+tool('redo','redo-2',tr('redo'),!history.canRedo)+tool('rename','pencil',tr('rename'))+tool('save','save',tr('save'),state.saving||!state.dirty)+renderVideoEditSourceButton(state.work,{disabled:state.loading||state.importing}):'',disabled:state.loading||state.importing});
    paintComposerWorkbar(container,toolbar);
  }
  function patch(){
    if(!host)return;patchToolbar();
    const homeStatus=host.querySelector('[data-ev-home-status]');
    if(homeStatus)homeStatus.innerHTML=state.error?esc(state.error):state.importing?esc(tr('importProgress',{percent:Math.round(state.importPercent*100)}))+' '+button('stop',tr('stop')):state.loading?esc(tr('loading')):'';
    for(const control of host.querySelectorAll('[data-composer-start] button[data-ev-action]'))control.disabled=state.loading||state.importing;
    for(const control of host.querySelectorAll('[data-ev-action=source-assets],[data-ev-action=source-file]'))control.disabled=state.loading||state.importing;
    const error=host.querySelector('[data-ev-error]');
    if(error){error.hidden=!state.error&&!state.conflict;error.innerHTML=esc(state.conflict?tr('conflict'):state.error)+(state.conflict?' '+button('reload',tr('reload')):'');}
    const recovery=host.querySelector('[data-ev-recovery]');
    if(recovery){recovery.hidden=!state.recovery;recovery.innerHTML=state.recovery?esc(tr('recovery'))+' '+button('restore-draft',tr('restoreDraft')):'';}
    if(!state.work)return;
    const admitting=Boolean(admission&&workCurrent(admission.epoch,admission.workId));state.admitting=admitting;
    const busy=running(state.job)||state.importing||admitting;
    const amount=admitting?NaN:state.importing?state.importPercent:Number(state.job?.progress),measured=Number.isFinite(amount);
    const progressLabel=measured?tr(state.importing?'importProgress':'processing',{percent:Math.round(amount*100)}):tr(state.importing?'importing':'queued');
    const failed=state.conflict||state.job?.status==='failed'||Boolean(state.error&&state.job?.status!=='canceled');
    const title=busy?progressLabel:state.job?.status==='canceled'?tr('stopped'):failed?state.conflict?tr('conflict'):state.error:state.work.transient&&!state.dirty?tr('chooseSource'):tr(state.saving?'saving':state.dirty?'unsaved':'savedState');
    paintComposerExecution(host,{state:failed?'failed':busy?'running':state.job?.status==='succeeded'?'complete':'ready',active:busy,title,detail:'',value:measured?Math.max(0,Math.min(1,amount)):null,max:1,progressLabel});
    const stop=host.querySelector('[data-composer-execution] [data-ev-action=stop]');if(stop){stop.hidden=!busy;stop.disabled=admitting||state.job?.status==='stopping';}
    const upscale=videoEditUpscaleStatus(state),outputActions=host.querySelector('[data-ev-upscale-output-actions]');
    if(outputActions){outputActions.hidden=state.panel!=='upscale';const markup=renderEditVideoUpscaleActions(state);if(outputActions.innerHTML!==markup)outputActions.innerHTML=markup;}
    const outputButton=host.querySelector('[data-ev-action=export]');if(outputButton){outputButton.hidden=state.panel==='upscale';outputButton.textContent=tr(state.draft.upscale?.enabled?'upscale':'export');}
    for(const action of ['preview','export']){const control=host.querySelector('[data-ev-action='+action+']');if(control)control.disabled=!hasSource()||busy||state.loading||state.conflict||state.saving||state.draft.upscale?.enabled&&!(action==='preview'?upscale.previewReady:upscale.exportReady);}
    for(const control of host.querySelectorAll('[data-ev-action=crop-tool],[data-ev-action=move-tool],[data-ev-action=trim-start-here],[data-ev-action=trim-end-here]'))control.disabled=!hasSource();
    const watermarkText=host.querySelector('[data-ev-watermark-text]'),watermarkImage=host.querySelector('[data-ev-watermark-image]');
    if(watermarkText)watermarkText.hidden=state.draft.watermark.type!=='text';if(watermarkImage)watermarkImage.hidden=state.draft.watermark.type!=='image';
    const matchButton=host.querySelector('[data-ev-action=match]');if(matchButton){matchButton.disabled=!hasSource()||!state.reference||state.matching||state.importing;matchButton.textContent=tr(state.matching?'matching':'analyzeMatch');}
    for(const control of host.querySelectorAll('[data-ev-action=before],[data-ev-action=edit],[data-ev-action=after],[data-ev-action=split]'))control.setAttribute('aria-pressed',String(control.dataset.evAction===state.compare));
    const resultState=videoEditResultState(state);const comparison=host.querySelector('[data-ev-action=split]');if(comparison)comparison.disabled=!resultState.url||!resultState.sourceUrl;const notice=host.querySelector('[data-ev-preview-status]');
    const adjustedColor=state.draft.colorTransform||state.draft.color.brightness!==0||state.draft.color.contrast!==1||state.draft.color.saturation!==1||state.draft.color.gamma!==1;
    if(notice){const help=state.compare==='edit'?tr('livePreviewHelp')+(adjustedColor?' '+tr('liveColorHelp'):''):state.compare==='before'?tr('originalHelp'):resultState.stale?tr('stale'):tr('renderedHelp');notice.title=help;notice.setAttribute('aria-label',help);notice.classList.toggle('has-color-hint',Boolean(adjustedColor&&state.compare==='edit'));}
    const badge=host.querySelector('[data-ev-view-badge]');if(badge){const text=state.compare==='edit'&&state.tool==='crop'?tr('cropOnVideo'):'';badge.textContent=text;badge.hidden=!text;}
    for(const control of host.querySelectorAll('[data-ev-action=crop-tool],[data-ev-action=move-tool]'))control.setAttribute('aria-pressed',String((control.dataset.evAction==='crop-tool')===(state.tool==='crop')));
    const doneCrop=host.querySelector('[data-ev-action=move-tool]');if(doneCrop)doneCrop.hidden=state.tool!=='crop';
    patchInspector();patchMedia(resultState);timeline?.update();patchResultActions();patchProposal();patchEditSummary(resultState);syncVideoEditControls(host,state);patchUpscale();
    const larger=host.querySelector('[data-ev-action=larger]');if(larger){larger.disabled=state.compare==='edit'||!host.querySelector('[data-ev-stage] video');larger.title=tr(state.compare==='edit'?'renderLargerHelp':'viewLarger');}
  }
  function sourceTime(){const media=host?.querySelector('[data-ev-stage] video');return (media?.currentTime||0)+(['after','split'].includes(state.compare)?state.job?.result?.sourceStart||0:0);}
  function patchEditSummary(resultState){
    if(!host||!state.draft)return;
    const rows=videoEditSummaryRows(state);
    for(const item of rows){
      const control=host.querySelector('[data-ev-summary="'+item.id+'"]');if(control){const value=control.querySelector('strong');if(value)value.textContent=item.value;control.title=item.value;control.classList.toggle('is-off',Boolean(item.off));}
      const tool=host.querySelector('.ev-tool-grid [data-ev-panel="'+item.id+'"]');if(tool)tool.dataset.evToolChanged=String(Boolean(item.changed));
    }
    const sourceTool=host.querySelector('.ev-tool-grid [data-ev-panel=source]');if(sourceTool)sourceTool.dataset.evToolChanged=String(videoEditFingerprint(state.draft.trim)!==videoEditFingerprint(state.capabilities?.defaults?.trim));
    const stale=host.querySelector('[data-ev-result-stale]');if(stale)stale.hidden=!resultState.url||!resultState.stale;
    const receipt=host.querySelector('[data-ev-preview-receipt]');if(receipt){const markup=renderVideoEditPreviewReceipt(state);if(receipt.innerHTML!==markup)receipt.innerHTML=markup;}
  }
  function patchInspector(){
    if(!host||!state.work)return;
    const labels={source:'source',frame:'frame',text:'textTool',captions:'captions',color:'basicColor',audio:'audio',upscale:'upscale',output:'output'};
    const heading=host.querySelector('[data-ev-inspector-title]');if(heading)heading.textContent=tr(labels[state.panel]||'frame');
    for(const control of host.querySelectorAll('[data-ev-action=select-tool]'))control.setAttribute('aria-pressed',String(control.dataset.evPanel===state.panel));
    const options=[];
    const tabs=host.querySelector('[data-ev-inspector-tabs]');if(tabs){const markup=options.map(([key,label])=>'<button type="button" data-ev-action="subtool" data-ev-subtool="'+key+'" aria-pressed="'+(state.subtools[state.panel]===key)+'">'+esc(tr(label))+'</button>').join('');if(tabs.innerHTML!==markup)tabs.innerHTML=markup;tabs.hidden=!options.length;}
    const groups={source:'source',trim:'source',frame:'frame',letterbox:'frame',title:'text',watermark:'text',captions:'captions',color:'color',audio:'audio',upscale:'upscale',output:'output'};
    for(const section of host.querySelectorAll('[data-ev-section]')){const name=section.dataset.evSection;section.hidden=groups[name]!==state.panel;}
    syncCaptionEditor();
  }
  function selectPanel(panel,subtool){
    if(!['source','frame','text','captions','color','audio','upscale','output'].includes(panel))return;
    state.panel=panel;if(subtool&&['frame','letterbox','title','watermark'].includes(subtool))state.subtools[panel]=subtool;
    if(panel!=='frame'||state.subtools.frame!=='frame')state.tool='arrange';
    if(state.collapsed){state.collapsed=false;host.querySelector('[data-ev-layout]')?.classList.remove('is-collapsed');store();region?.refresh();}
    patchInspector();livePreview?.update();syncVideoEditControls(host,state);patchUpscale();patch();if(panel==='upscale')void ensureUpscale();
  }
  function canvasPreset(value){
    if(!state.draft)return;
    const size={original:[null,null],portrait:[1080,1920],landscape:[1920,1080],square:[1080,1080],custom:[Math.max(64,Math.min(4096,Math.round((hasSource()?state.work.source.width:state.draft.canvas.width||1024)/2)*2)),Math.max(64,Math.min(4096,Math.round((hasSource()?state.work.source.height:state.draft.canvas.height||576)/2)*2))]}[value];
    if(!size)return;[state.draft.canvas.width,state.draft.canvas.height]=size;changed('canvas-preset');syncFields();
  }
  function syncCaptionEditor(){
    if(!host)return;const selected=state.selectedCue>=0;
    for(const control of host.querySelectorAll('[data-ev-cue-index]')){
      const active=Number(control.dataset.evCueIndex)===state.selectedCue;
      if(control.classList.contains('ev-caption-row'))control.setAttribute('aria-current',String(active));else control.setAttribute('aria-pressed',String(active));
    }
    for(const [selector,value]of [['[data-ev-caption-start]',state.caption.start],['[data-ev-caption-end]',state.caption.end],['[data-ev-caption-text]',state.caption.text]]){const input=host.querySelector(selector);if(input&&(input!==host.ownerDocument.activeElement||!state.creatingCaption))input.value=String(value);}
    const heading=host.querySelector('[data-ev-caption-selection]');if(heading)heading.textContent=selected?tr('selectedCaption',{number:state.selectedCue+1}):tr('newCaption');
    for(const action of ['update-caption','delete-caption']){const control=host.querySelector('[data-ev-action='+action+']');if(control)control.hidden=!selected;}
    const add=host.querySelector('[data-ev-action=add-caption]');if(add)add.hidden=selected;
    const draft=host.querySelector('[data-ev-caption-draft]');if(draft)draft.hidden=!state.creatingCaption||selected;
  }
  function selectCaption(cue,seek=true){
    if(!cue)return;state.creatingCaption=false;state.selectedCue=Number.isInteger(cue.index)?cue.index:-1;state.caption={start:cue.start,end:cue.end,text:cue.text};selectPanel('captions');syncCaptionEditor();if(seek)seekSourceTime(Math.max(state.draft.trim.start,cue.start));
  }
  function restoreCaptionEditor(position){
    if(state.selectedCue<0)return;
    const cue=videoEditCaptionCues(state.draft.subtitles.srt)[state.selectedCue];
    if(cue)state.caption={...cue};
    else{state.selectedCue=-1;const start=Math.max(0,Math.min(state.work.source.duration-.1,position));state.caption={start,end:Math.min(state.work.source.duration,start+2),text:''};}
  }
  function patchMedia({url,sourceUrl,comparisonUrl,comparisonStart}){
    const stage=host?.querySelector('[data-ev-stage]');if(!stage)return;
    const edit=state.compare==='edit',before=!['after','split'].includes(state.compare),selected=edit?videoEditMediaUrl(state.work.source.url):before?sourceUrl:url,key=state.compare+':'+selected;
    if(key===mediaKey){livePreview?.update();return;}
    const previous=stage.querySelector('video'),time=previous?.currentTime||0,wasBefore=!mediaKey.startsWith('after:')&&!mediaKey.startsWith('split:');
    const renderStart=state.job?.result?.sourceStart??((state.job?.settings?.trim.start??state.draft?.trim.start??0)+(state.job?.mode==='preview'?(state.job.start??jobs[state.work.id]?.start??0):0));
    const alignedTime=previous?(before?(wasBefore?time:renderStart+time):(wasBefore?Math.max(0,time-renderStart):time)):(before?(state.draft?.trim.start||0):0);
    livePreview?.destroy();livePreview=null;
    if(previous)try{previous.pause();}catch{}
    stage.replaceChildren();mediaKey=key;
    if(!selected){stage.innerHTML='<div class="ev-empty"><span aria-hidden="true">'+icon('video')+'</span><h2>'+esc(tr(hasSource()?'emptyResult':'chooseSource'))+'</h2><p>'+esc(tr(hasSource()?'renderFirst':'homeHelp'))+'</p>'+(!hasSource()?renderVideoEditSourceActions({primary:true}):'')+'</div>';return;}
    const media=host.ownerDocument.createElement('video');media.controls=true;media.playsInline=true;media.preload='metadata';media.src=selected;media.setAttribute('aria-label',tr(before?'original':'processed'));
    media.addEventListener('loadedmetadata',()=>{if(mediaKey!==key)return;const pending=media.dataset.evSourceSeek;try{media.currentTime=Math.min(Math.max(0,pending===undefined?alignedTime:Number(pending)),Math.max(0,media.duration-.001));}catch{}delete media.dataset.evSourceSeek;livePreview?.update();},{once:true});
    media.addEventListener('error',()=>{const node=host?.querySelector('[data-ev-player-error]');if(node){node.hidden=false;node.textContent=tr('mediaError');}});
    for(const event of ['timeupdate','seeked','loadedmetadata'])media.addEventListener(event,()=>timeline?.update());
    stage.append(media);
    if(state.compare==='split'&&url&&(comparisonUrl||sourceUrl))livePreview=createVideoEditComparison({stage,media,sourceUrl:comparisonUrl||sourceUrl,sourceStart:Number.isFinite(comparisonStart)?comparisonStart:renderStart,labels:key=>tr(state.job?.result?.beforeUrl&&key==='original'?'beforeUpscale':state.job?.result?.beforeUrl&&key==='processed'?'afterUpscale':key)});
    if(edit){const workId=state.work.id;livePreview=createVideoEditPreview({stage,media,playbackHost:host.querySelector('[data-ev-timeline-playback]')||host.querySelector('.ev-timeline-header'),compactPlayback:true,labels:tr,onSelect:(kind,target)=>{
      if(kind.startsWith('crop:'))selectPanel('frame','frame');else if(kind==='caption'){const cues=videoEditCaptionCues(state.draft.subtitles.srt).map((cue,index)=>({...cue,index})),cue=cues[Number(target?.dataset.evCueIndex)]||cues.find(cue=>media.currentTime>=cue.start&&media.currentTime<cue.end);if(cue)selectCaption(cue,false);else selectPanel('captions');}else selectPanel('text',kind);
    },getState:()=>({source:state.work.source,settings:state.draft,logo:state.logo,fonts:state.capabilities.fonts,tool:state.tool,disabled:state.loading||state.importing||state.conflict,panel:state.panel,subtool:state.subtools.text,selectedCue:state.selectedCue}),onEdit:(parts,{phase,key})=>{
      if(state.work?.id!==workId)return;clearTimeout(saveTimer);if(parts)for(const [name,value]of Object.entries(parts))state.draft[name]=copy(value);
      state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);syncFields();
      if(phase==='commit')changed(key);else if(phase==='cancel'){store();if(state.dirty&&!state.conflict)saveTimer=setTimeout(()=>void flush(),700);patch();}
    }});}
    const node=host.querySelector('[data-ev-player-error]');if(node)node.hidden=true;
  }
  function syncFields(){
    for(const element of host?.querySelectorAll('[data-ev-field]')||[]){
      const path=element.dataset.evField.split('.');let value=path.reduce((object,key)=>object?.[key],state.draft);
      if(value===undefined&&path[0]==='subtitles'&&path[1]==='position')value=path[2]==='x'?.5:1-state.draft.subtitles.margin;
      if(element===host.ownerDocument.activeElement)continue;
      if(element.type==='checkbox')element.checked=Boolean(value);
      else element.value=videoEditControlDisplay(element,value);
    }
    const margin=host?.querySelector('[data-ev-caption-margin]');if(margin)margin.hidden=Boolean(state.draft?.subtitles.position);
    for(const output of host?.querySelectorAll('[data-ev-color-value]')||[]){const value=output.dataset.evColorValue.split('.').reduce((object,key)=>object?.[key],state.draft);output.textContent=String(value||'').toUpperCase();}
    const cues=host?.querySelector('[data-ev-caption-list]');if(cues){const markup=renderVideoEditCaptionList(state);if(cues.innerHTML!==markup)cues.innerHTML=markup;}syncVideoEditControls(host,state);
  }
  function seekSourceTime(time){
    if(!hasSource())return;
    state.compare='edit';state.tool='arrange';patch();const media=host.querySelector('[data-ev-stage] video');
    if(media){const target=Math.max(0,Math.min(state.work.source.duration-.001,time+.001));if(media.readyState===0)media.dataset.evSourceSeek=String(target);try{media.currentTime=target;}catch{}}livePreview?.update();timeline?.update();
  }
  function restorePlayhead(absoluteTime){
    const media=host?.querySelector('[data-ev-stage] video');if(!media||!state.work)return;
    const start=state.draft.trim.start,end=state.draft.trim.end??state.work.source.duration;
    const absolute=Math.max(start,Math.min(Math.max(start,end-.001),absoluteTime));
    const target=['after','split'].includes(state.compare)?Math.max(0,absolute-(state.job?.result?.sourceStart||0)):absolute;
    if(media.readyState===0)media.dataset.evSourceSeek=String(target);try{media.currentTime=target;}catch{}livePreview?.update();timeline?.update();
  }
  function patchResultActions(){
    const target=host?.querySelector('[data-ev-result-actions]');if(!target)return;
    const job=state.job,result=job?.result,saved=job?.saved;
    if(job?.status!=='succeeded'||!videoEditMediaUrl(result?.url)){target.replaceChildren();return;}
    const assetId=saved?.assetId||job.assetId;
    const markup=renderComposerIconLink({icon:'download',label:tr('download'),href:result.url,download:'',className:'composer-control-bare'})+
      (assetId?renderComposerIconButton({icon:'folder-open',label:tr('openAsset'),className:'composer-control-bare',attributes:'data-ev-action="result-asset" data-ev-id="'+esc(assetId)+'"'}):job.mode==='export'||result.mode==='export'?button('save-asset',tr('saveAsset')):'');
    if(target.innerHTML!==markup)target.innerHTML=markup;
  }
  function patchProposal(){
    const target=host?.querySelector('[data-ev-match-proposal]');if(!target)return;
    if(!state.proposal){target.replaceChildren();return;}
    const value=state.proposal,transform=value.colorTransform||value.proposal?.colorTransform,usable=Boolean(transform)&&value.status!=='no-improvement';
    const before=value.metrics?.before?.rgbMeanAbsoluteError,after=value.metrics?.after?.rgbMeanAbsoluteError;
    const metric=Number.isFinite(before)&&Number.isFinite(after)?'<p>'+esc(tr('sampleDifference',{before:before.toFixed(2),after:after.toFixed(2)}))+'</p>':'';
    const markup='<div class="ev-match-proposal"><p>'+esc(tr(usable?'matchWarning':'matchNoImprovement'))+'</p>'+metric+
      (usable?'<p>'+esc(tr('matchReplacesColor'))+'</p>':'')+
      '<div class="ev-buttons">'+(usable?button('apply-match',tr('applyMatch')):'')+button('dismiss-match',tr('dismissMatch'))+'</div></div>';
    if(target.innerHTML!==markup)target.innerHTML=markup;
  }
  function syncTabs(){
    const byId=new Map([...state.works,...state.tabs.map(item=>({id:item.id,name:item.title}))].map(row=>[row.id,row]));
    for(const [key,value]of Object.entries(cache))if(value?.transient&&value.settings)byId.set(key,{id:key,name:value.name});
    if(state.work)byId.set(state.work.id,state.work);
    state.tabs=opened.filter(key=>byId.has(key)).map(key=>({id:key,title:byId.get(key).name||tr('newWork')}));
    store();
  }
  async function loadWorks({trash=false}={}){
    const own=epoch,result=await api('/works'+(trash?'?trash=true':''));if(!current(own))return;
    const items=(result.items||[]).filter(row=>videoEditIdentifier(row.id));
    if(trash)state.trash=items;else{state.works=items;syncTabs();}
  }
  async function readWork(workId,{discard=false}={}){
    if(!videoEditIdentifier(workId))return false;
    if(!discard&&state.work?.id===workId&&state.work.transient)return true;
    const own=epoch,serial=++loadSerial;
    if(!discard&&!await flush()||!current(own)||serial!==loadSerial)return false;
    invalidateMatch();
    state.loading=true;state.error='';state.conflict=false;patch();
    try{
      const local=cache[workId],result=local?.transient?{work:{id:workId,name:local.name,revision:0,sourceId:null,settings:local.settings,transient:true}}:await api('/works/'+encodeURIComponent(workId));if(!current(own)||serial!==loadSerial)return false;
      const work=result.work;if(!work||work.id!==workId||!work.settings||work.sourceId&&!work.source)throw new Error(tr('sourceMissing'));
      if(state.work?.transient&&!state.dirty&&state.work.id!==work.id){opened=opened.filter(key=>key!==state.work.id);delete cache[state.work.id];}
      state.work=presentWork(work);state.draft=draftSettings(work.settings);state.dirty=work.transient===true;state.recovery=null;state.logo=null;state.reference=null;state.matchSourceTime=0;state.matchReferenceTime=0;state.proposal=null;state.job=null;state.jobSettings='';state.compare='edit';state.tool='arrange';state.selectedCue=-1;state.creatingCaption=false;updateWaveform();
      const recover=cache[work.id];if(recover?.settings){if(recover.revision===work.revision){state.draft=draftSettings(recover.settings);state.dirty=work.transient===true||videoEditFingerprint(state.draft)!==videoEditFingerprint(work.settings);}else state.recovery=copy(recover);}
      history.reset(state.draft);opened=[...opened.filter(key=>key!==work.id),work.id].slice(-16);syncTabs();paint();if(state.draft.upscale?.enabled)void ensureUpscale();
      const prior=work.latestJob||jobs[work.id];
      if(videoEditIdentifier(prior?.id)){
        try{state.jobSettings=prior.settings&&typeof prior.settings==='object'?videoEditRenderFingerprint({sourceId:prior.sourceId||work.sourceId,settings:prior.settings}):jobs[work.id]?.settings?videoEditRenderFingerprint(JSON.parse(jobs[work.id].settings)):'';}catch{state.jobSettings='';}
        jobs[work.id]={id:prior.id,settings:state.jobSettings,...(jobs[work.id]?.id===prior.id&&jobs[work.id]?.autoSave?{autoSave:jobs[work.id].autoSave}:{})};await pollJob(prior.id);
      }
      return true;
    }catch(problem){if(current(own)&&serial===loadSerial&&problem.name!=='AbortError'){state.error=problem.message;patch();}return false;}
    finally{if(current(own)&&serial===loadSerial){state.loading=false;patch();}}
  }
  async function refreshCurrent(){
    const own=epoch,workId=state.work?.id;if(!workId||state.work.transient)return;
    const result=await api('/works/'+encodeURIComponent(workId));if(!workCurrent(own,workId))return;
    state.work=presentWork(result.work);syncTabs();patch();
  }
  async function newSource(source){
    const own=epoch,serial=loadSerial;if(!await flush()||!current(own)||serial!==loadSerial)return false;
    const prior=state.work,attach=prior&&!prior.transient&&!hasSource(),settings=prior?.transient?copy(state.draft):undefined;
    const result=await api(attach?'/works/'+prior.id:'/works',{method:attach?'PUT':'POST',body:attach?{expectedRevision:prior.revision,sourceId:source.id}:{name:source.name?.replace(/\.[^.]+$/,'')||tr('newWork'),sourceId:source.id,...(settings?{settings}:{})}});
    if(!current(own)||serial!==loadSerial)return false;if(prior?.transient){opened=opened.filter(key=>key!==prior.id);delete cache[prior.id];}await loadWorks();return current(own)&&serial===loadSerial?readWork(result.work.id):false;
  }
  async function importAsset(assetId,purpose='source'){
    if(!videoEditIdentifier(assetId))return false;
    invalidateMatch();
    const own=epoch,workId=state.work?.id||'';state.importing=true;state.error='';patch();
    try{const result=await api('/sources',{method:'POST',body:{assetId}});if(!current(own)||(state.work?.id||'')!==workId)return false;
      if(purpose==='reference'){state.reference=result.source;state.matchReferenceTime=Math.max(0,result.source.duration-1/(result.source.fps||24));state.proposal=null;paint();return true;}
      return await newSource(result.source);
    }catch(problem){if(current(own)&&problem.name!=='AbortError'){state.error=problem.message;patch();}return false;}
    finally{if(current(own)){state.importing=false;patch();}}
  }
  async function bytes(blob){
    if(typeof blob.arrayBuffer==='function')return new Uint8Array(await blob.arrayBuffer());
    return new Promise((resolve,reject)=>{const reader=new host.ownerDocument.defaultView.FileReader();reader.onload=()=>resolve(new Uint8Array(reader.result));reader.onerror=()=>reject(new Error(tr('error')));reader.readAsArrayBuffer(blob);});
  }
  function base64(buffer){
    let binary='';for(let offset=0;offset<buffer.length;offset+=32768)binary+=String.fromCharCode(...buffer.subarray(offset,offset+32768));
    return (host?.ownerDocument.defaultView.btoa||globalThis.btoa)(binary);
  }
  async function importVideoFile(file,purpose='source'){
    if(!file)return;const maximum=state.capabilities?.limits?.uploadBytes||2*1024**3;
    if(file.size<=0||file.size>maximum){state.error=tr('uploadLimit',{size:Math.round(maximum/1024**2)});patch();return;}
    invalidateMatch();
    const own=epoch,workId=state.work?.id||'';uploadController?.abort();const Controller=host.ownerDocument.defaultView.AbortController;uploadController=new Controller();const signal=uploadController.signal;
    state.importing=true;state.importPercent=0;state.error='';patch();let uploadId='',finished=false;
    try{
      const created=await api('/uploads',{method:'POST',body:{name:file.name,size:file.size},signal});
      uploadId=created.upload?.id||created.id;if(!videoEditIdentifier(uploadId))throw new Error(tr('error'));uploadIdActive=uploadId;
      const chunkSize=Math.min(state.capabilities?.limits?.chunkBytes||1024**2,1024**2);
      for(let offset=0;offset<file.size;offset+=chunkSize){
        if(signal.aborted||!current(own))return;
        const chunk=await bytes(file.slice(offset,Math.min(file.size,offset+chunkSize)));
        await api('/uploads/'+uploadId+'/chunks',{method:'POST',body:{offset,data:base64(chunk)},signal});
        if(!current(own))return;state.importPercent=Math.min(1,(offset+chunk.length)/file.size);patch();
      }
      const complete=await api('/uploads/'+uploadId+'/complete',{method:'POST',body:{},signal});
      finished=true;if(uploadIdActive===uploadId)uploadIdActive='';
      if(!current(own)||(state.work?.id||'')!==workId||signal.aborted)return;
      if(purpose==='reference'){state.reference=complete.source;state.matchReferenceTime=Math.max(0,complete.source.duration-1/(complete.source.fps||24));state.proposal=null;paint();}
      else await newSource(complete.source);
    }catch(problem){if(current(own)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
    finally{if(!finished&&uploadId)await cancelUpload(uploadId);if(uploadIdActive===uploadId)uploadIdActive='';if(current(own)){state.importing=false;uploadController=null;patch();}}
  }
  async function cancelUpload(uploadId){try{await api('/uploads/'+uploadId+'/cancel',{method:'POST',body:{},signal:null});}catch{/* An interrupted private upload may already have been removed. */}}
  async function importLogo(body){
    if(!state.work)return false;const own=epoch,workId=state.work.id;
    state.importing=true;state.error='';patch();
    try{const result=await api('/images',{method:'POST',body});if(!workCurrent(own,workId))return false;
      state.logo=result.source;state.draft.watermark.imageSourceId=result.source.id;state.draft.watermark.type='image';state.draft.watermark.enabled=true;state.panel='text';state.subtools.text='watermark';changed('watermark-source');paint();return true;
    }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}return false;}
    finally{if(workCurrent(own,workId)){state.importing=false;patch();}}
  }
  function changed(key=''){
    if(!state.work||!state.draft)return;
    history.capture(state.draft,{key});state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);
    state.error='';state.recovery=null;store();clearTimeout(saveTimer);
    if(!state.conflict)saveTimer=setTimeout(()=>void flush(),700);
    if(state.compare==='after')state.compare='edit';syncFields();patch();
  }
  async function flush(){
    clearTimeout(saveTimer);saveTimer=null;
    if(!state.work||!state.dirty)return true;
    if(state.conflict)return false;
    if(savePromise){const success=await savePromise;if(!success)return false;return state.dirty&&!state.conflict?flush():!state.conflict;}
    const own=epoch,workId=state.work.id,payload=copy(state.draft),revision=state.work.revision,transient=state.work.transient===true,name=state.work.name;state.saving=true;patch();let savedId=workId;
    const pending=(async()=>{
      try{const result=await api(transient?'/works':'/works/'+workId,{method:transient?'POST':'PUT',body:transient?{name,settings:payload}:{expectedRevision:revision,settings:payload},...(transient?{signal:null}:{})});
        if(transient){
          if(!videoEditIdentifier(result.work?.id))throw Error(tr('savingFailed'));savedId=result.work.id;
          const retainedDraft=cache[workId];delete cache[workId];opened=opened.map(key=>key===workId?savedId:key);
          if(state.work?.id!==workId){if(retainedDraft?.settings&&videoEditFingerprint(retainedDraft.settings)!==videoEditFingerprint(payload))cache[savedId]={revision:result.work.revision,name,settings:retainedDraft.settings};state.works=[result.work,...state.works.filter(row=>row.id!==savedId)];syncTabs();return true;}
        }else if(!workCurrent(own,workId))return false;
        state.work=presentWork(result.work);state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(payload);state.error='';
        if(!state.dirty)state.draft=copy(result.work.settings);
        state.works=transient?[result.work,...state.works.filter(row=>row.id!==savedId)]:state.works.map(row=>row.id===workId?result.work:row);syncTabs();store();return true;
      }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message||tr('savingFailed');state.conflict=problem.status===409;store();}return false;}
      finally{if(state.work?.id===savedId){state.saving=false;patch();}}
    })();
    savePromise=pending;const saved=await pending;if(savePromise===pending)savePromise=null;return saved;
  }
  function syncPreviewRange(){
    const source=state.work?.source,trim=state.draft?.trim||{},range=Math.max(.01,Math.min(trim.end??source?.duration??30,source?.duration??30)-(trim.start||0));
    state.previewStart=Math.max(0,Math.min(Number(state.previewStart)||0,range-.01));
    state.previewDuration=Math.max(.01,Math.min(Number(state.previewDuration)||4,30,range-state.previewStart));
    for(const [name,value] of [['start',state.previewStart],['duration',state.previewDuration]]){
      const input=host?.querySelector('[data-ev-preview-'+name+']');if(input)input.value=String(Math.round(value*100)/100);
    }
  }
  async function render(mode){
    if(!hasSource()||running(state.job)||state.importing||admission)return;
    syncPreviewRange();
    const own=epoch,serial=loadSerial,workId=state.work.id,ticket={epoch:own,workId};admission=ticket;patch();
    try{
      const saved=await flush();if(!workCurrent(own,workId)||serial!==loadSerial)return;
      if(!saved){state.error=state.error||tr('saveBeforeRender');return;}
      const settings=videoEditRenderFingerprint({sourceId:state.work.sourceId,settings:state.draft}),start=mode==='preview'?state.previewStart:0,autoSave=mode==='export'&&state.draft.upscale?.enabled?{name:state.work.name,...(state.folder?{folder:state.folder}:{})}:null;state.error='';
      const result=await api('/works/'+workId+'/render',{method:'POST',body:{mode,expectedRevision:state.work.revision,requestId:id(),...(mode==='preview'?{start,duration:state.previewDuration}:{})}});
      if(!current(own))return;jobs[workId]={id:result.job.id,settings,start,...(autoSave?{autoSave}:{})};store();
      if(!workCurrent(own,workId))return;state.job=result.job;state.jobSettings=settings;state.compare='after';patch();
      if(running(state.job))schedulePoll(state.job.id);else await settleJob();
    }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
    finally{if(admission===ticket)admission=null;if(current(own))patch();}
  }
  function schedulePoll(jobId){clearTimeout(pollTimer);pollTimer=setTimeout(()=>void pollJob(jobId),host?.ownerDocument.hidden?Math.max(5000,pollMs):pollMs);}
  async function settleJob(){
    const job=state.job;if(!terminal(job))return;
    if(job.status==='failed')state.error=job.error?.message||tr('error');
    else if(job.status==='canceled')state.error=tr('stopped');
    else if(job.result){state.compare='after';if(job.mode==='export'&&jobs[state.work.id]?.autoSave&&!job.saved?.assetId)await saveAsset();}
    patch();
  }
  async function pollJob(jobId){
    const own=epoch,workId=state.work?.id;if(!workId||!videoEditIdentifier(jobId))return;
    try{const result=await api('/jobs/'+jobId);if(!workCurrent(own,workId)||jobs[workId]?.id!==jobId)return;
      state.job=result.job;if(state.job.settings)state.jobSettings=videoEditRenderFingerprint({sourceId:state.job.sourceId||state.work.sourceId,settings:state.job.settings});patch();if(running(state.job))schedulePoll(jobId);else await settleJob();
    }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
  }
  async function stop(){
    if(state.importing){uploadController?.abort();if(uploadIdActive)void cancelUpload(uploadIdActive);state.importing=false;state.importPercent=0;patch();return;}
    if(!running(state.job))return;const own=epoch,workId=state.work.id,jobId=state.job.id;
    try{const result=await api('/jobs/'+jobId+'/cancel',{method:'POST',body:{}});if(!workCurrent(own,workId))return;state.job=result.job;patch();if(running(state.job))schedulePoll(jobId);}
    catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
  }
  async function saveAsset(){
    const job=state.job;if(job?.status!=='succeeded'||job.saved?.assetId)return;
    const own=epoch,workId=state.work.id;
    try{const result=await api('/jobs/'+job.id+'/save',{method:'POST',body:jobs[workId]?.autoSave||{name:state.work.name,...(state.folder?{folder:state.folder}:{})}});
      if(!workCurrent(own,workId))return;state.job=result.job;if(jobs[workId]?.id===job.id){delete jobs[workId].autoSave;store();}await refreshCurrent();await loadWorks();toast(tr('savedAsset'));patch();
    }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
  }
  async function matchColors(){
    if(!hasSource()||!state.reference||state.matching)return;
    const own=epoch,serial=++matchSerial,workId=state.work.id,sourceId=state.work.sourceId,referenceSourceId=state.reference.id,sourceTime=state.matchSourceTime,referenceTime=state.matchReferenceTime;
    const Controller=host.ownerDocument.defaultView.AbortController,controller=matchController=new Controller();
    const stillCurrent=()=>serial===matchSerial&&workCurrent(own,workId)&&state.work.sourceId===sourceId&&state.reference?.id===referenceSourceId&&state.matchSourceTime===sourceTime&&state.matchReferenceTime===referenceTime;
    state.matching=true;state.error='';patch();
    try{const proposal=await api('/color-match',{method:'POST',body:{sourceId,referenceSourceId,sourceTime,referenceTime},signal:controller.signal});
      if(!stillCurrent()||controller.signal.aborted)return;state.proposal={...(proposal.match||proposal),context:{workId,sourceId,referenceSourceId,sourceTime,referenceTime}};patchProposal();
    }catch(problem){if(stillCurrent()&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
    finally{if(matchController===controller)matchController=null;if(stillCurrent()){state.matching=false;patch();}}
  }
  function openPicker(purpose='source',kind='video'){
    pickerTarget={purpose,epoch,workId:state.work?.id||''};const picker=kind==='image'?logoPicker:videoPicker;
    picker.setBusy(false);picker.openAssets(host.ownerDocument.activeElement);
  }
  function openFile(purpose='source'){
    pickerTarget={purpose,epoch,workId:state.work?.id||''};host.querySelector('[data-ev-video-file]')?.click();
  }
  function openDialog(selector){const dialog=host?.querySelector(selector);if(!dialog)return;try{dialog.showModal();}catch{dialog.setAttribute('open','');}}
  function closeDialogs(){for(const dialog of host?.querySelectorAll('dialog[open]')||[])try{dialog.close();}catch{dialog.removeAttribute('open');}}
  async function openSaved(trash=false){
    try{await loadWorks({trash});if(!host)return;const dialog=host.querySelector('[data-ev-picker]');dialog.dataset.trash=String(trash);
      dialog.querySelector('[data-ev-work-list]').innerHTML=renderVideoEditSavedRows(state,{trash})+'<footer class="ev-trash-footer">'+button('saved-view',tr(trash?'activeWorks':'trash'),'data-ev-trash="'+(!trash)+'"')+'</footer>';openDialog('[data-ev-picker]');
    }catch(problem){state.error=problem.message;patch();}
  }
  async function mutateWork(action,workId){
    if(!videoEditIdentifier(workId)||state.loading)return;const own=epoch,serial=loadSerial;
    if(state.work?.id===workId&&!await flush()||!current(own)||serial!==loadSerial)return;state.loading=true;patch();
    try{const listed=[...state.works,...state.trash].find(work=>work.id===workId),full=listed?.revision?listed:(await api('/works/'+workId)).work;
      if(!current(own)||serial!==loadSerial)return;
      await api('/works/'+workId+'/'+action,{method:'POST',body:{expectedRevision:full.revision}});
      if(!current(own)||serial!==loadSerial)return;
      if(action!=='restore'){opened=opened.filter(key=>key!==workId);delete cache[workId];delete jobs[workId];if(state.work?.id===workId){state.work=null;state.draft=null;}}
      closeDialogs();await loadWorks();if(!current(own)||serial!==loadSerial)return;syncTabs();state.loading=false;if(!state.work)blankWork();paint();
    }catch(problem){if(current(own)&&serial===loadSerial){state.loading=false;state.error=problem.message;patch();}}
  }
  async function action(name,control){
    if(name==='source-assets')openPicker();else if(name==='source-file')openFile();else if(name==='reference-assets')openPicker('reference');else if(name==='reference-file')openFile('reference');
    else if(name==='logo-assets')openPicker('logo','image');else if(name==='logo-file')host.querySelector('[data-ev-logo-file]').click();
    else if(name==='open')await openSaved();else if(name==='open-work'){if(await readWork(control.dataset.evId))closeDialogs();}
    else if(name==='saved-view')await openSaved(control.dataset.evTrash==='true');
    else if(name==='dismiss')closeDialogs();
    else if(name==='new'){const own=epoch,serial=loadSerial;if(await flush()&&current(own)&&serial===loadSerial){blankWork();paint();}}
    else if(name==='close-work'){
      const own=epoch,serial=loadSerial,active=control.dataset.evId===state.work?.id;if(!active&&cache[control.dataset.evId]?.transient){state.error=tr('savingFailed');patch();return;}
      if(active&&!await flush()||!current(own)||serial!==loadSerial)return;const closingId=active?state.work?.id:control.dataset.evId;
      opened=opened.filter(key=>key!==closingId);if(active)blankWork();syncTabs();paint();
    }
    else if(name==='undo'||name==='redo'){const position=sourceTime(),value=history[name](state.draft);if(value){state.draft=value;restoreCaptionEditor(position);state.dirty=videoEditFingerprint(value)!==videoEditFingerprint(state.work.settings);store();clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush(),700);paint();restorePlayhead(position);}}
    else if(name==='save')await flush();
    else if(name==='rename')openDialog('[data-ev-rename]');
    else if(name==='reload'){delete cache[state.work.id];await readWork(state.work.id,{discard:true});}
    else if(name==='restore-draft'&&state.recovery){state.draft=copy(state.recovery.settings);state.recovery=null;changed('restore');paint();}
    else if(name==='select-tool')selectPanel(control.dataset.evPanel);
    else if(name==='canvas-preset')canvasPreset(control.dataset.evValue);
    else if(name==='setting-choice'){
      const path=control.dataset.evPath;if(!['canvas.fit','watermark.type','output.format','output.quality','output.fps'].includes(path))return;
      const raw=control.dataset.evValue,type=control.dataset.evValueType,value=type==='null'?null:type==='number'?Number(raw):raw;
      if(type==='number'&&!Number.isFinite(value))return;
      if(setVideoEditField(state.draft,path,value)){changed(path);syncFields();}
    }
    else if(name==='srt-editor')openDialog('[data-ev-srt-editor]');
    else if(name==='upscale-refresh')await ensureUpscale(true);
    else if(name==='upscale-toggle'){
      state.draft.upscale=videoEditUpscaleWithDefaults(state.draft.upscale,state.upscaleCatalog);state.draft.upscale.enabled=!state.draft.upscale.enabled;
      if(state.draft.upscale.enabled){const own=epoch,workId=state.work.id;await ensureUpscale();if(!workCurrent(own,workId))return;}
      changed('upscale-enabled');
    }
    else if(name==='upscale-engine'&&['seedvr2','rtx-vsr'].includes(control.dataset.evEngine)){
      state.draft.upscale=videoEditUpscaleWithDefaults({...state.draft.upscale,engine:control.dataset.evEngine},state.upscaleCatalog);changed('upscale-engine');
    }
    else if(name==='upscale-full'||name==='upscale-selection'){
      if(!hasSource()||running(state.job)||state.importing||state.loading||state.saving||state.conflict||admission)return;
      const status=videoEditUpscaleStatus(state);if(!(name==='upscale-full'?status.fullExportReady:status.exportReady))return;
      state.draft.upscale={...state.draft.upscale,enabled:true};
      if(name==='upscale-full')state.draft.trim={start:0,end:null};
      changed(name);await render('export');
    }
    else if(name==='upscale-preview'){
      const own=epoch,workId=state.work.id;state.draft.upscale=videoEditUpscaleWithDefaults({...state.draft.upscale,enabled:true},state.upscaleCatalog);await ensureUpscale();if(!workCurrent(own,workId))return;
      syncPreviewRange();changed('upscale-preview');if(videoEditUpscaleStatus(state).previewReady)await render('preview');
    }
    else if(name==='upscale-hub'){const environmentId=state.draft.upscale?.environmentId||'',rtx=state.draft.upscale?.engine==='rtx-vsr';navigate('comfy/'+(rtx?'workspace?'+new URLSearchParams({setup:'nodes',environmentId,returnTo:'edit/video'}):modelHubTarget({environmentId,bundleId:'seedvr2',returnTo:'edit/video'})));}
    else if(name==='subtool')selectPanel(state.panel,control.dataset.evSubtool);
    else if(name==='collapse'){state.collapsed=!state.collapsed;store();host.querySelector('[data-ev-layout]')?.classList.toggle('is-collapsed',state.collapsed);region?.refresh();}
    else if(name==='before'||name==='after'||name==='edit'||name==='split'){livePreview?.finish();state.compare=name;patch();}
    else if(name==='crop-tool'||name==='move-tool'){if(!hasSource())return;livePreview?.finish();state.compare='edit';state.tool=name==='crop-tool'?'crop':'arrange';selectPanel('frame','frame');patch();}
    else if(name==='reset-crop'){state.draft.crop=copy(state.capabilities.defaults.crop);changed('reset-crop');}
    else if(name==='reset-caption-position'){state.draft.subtitles.position=null;changed('reset-caption-position');}
    else if(name==='trim-start-here'||name==='trim-end-here'){
      if(!hasSource())return;
      const player=host.querySelector('[data-ev-stage] video'),offset=['after','split'].includes(state.compare)?state.job?.result?.sourceStart||0:0,time=(player?.currentTime||0)+offset;
      if(name==='trim-start-here')state.draft.trim.start=Math.max(0,Math.min(time,(state.draft.trim.end??state.work.source.duration)-.01));
      else state.draft.trim.end=Math.max(state.draft.trim.start+.01,Math.min(state.work.source.duration,time));changed('trim-playhead');
    }
    else if(name==='larger'){const player=host.querySelector('[data-ev-stage] video'),url=videoEditMediaUrl(player?.getAttribute('src')),metadata=state.compare==='before'?state.work.source:state.job?.result;if(url)mediaViewer.open({mediaType:'video',mediaUrl:url,width:metadata?.width,height:metadata?.height,title:state.work.name+' · '+tr(state.compare==='before'?'original':'processed')},{origin:control,inlineMedia:player});}
    else if(name==='preview'||name==='export')await render(name);
    else if(name==='stop')await stop();
    else if(name==='save-asset')await saveAsset();
    else if(name==='result-asset')navigate('assets/videos?asset='+encodeURIComponent(control.dataset.evId));
    else if(name==='srt-file')host.querySelector('[data-ev-srt-file]').click();
    else if(name==='new-caption'){const start=Math.max(0,Math.min(sourceTime(),state.work.source.duration-.1));state.creatingCaption=true;state.selectedCue=-1;state.caption={start,end:Math.min(state.work.source.duration,start+2),text:''};syncCaptionEditor();host.querySelector('[data-ev-caption-text]')?.focus();}
    else if(name==='save-inline-caption'||name==='delete-inline-caption'){
      const row=control.closest('[data-ev-cue-index]'),index=Number(row?.dataset.evCueIndex),cue=videoEditCaptionCues(state.draft.subtitles.srt)[index];if(!row||!cue)return;
      state.selectedCue=index;state.caption={start:Number(row.querySelector('[data-ev-inline-caption=start]').value),end:Number(row.querySelector('[data-ev-inline-caption=end]').value),text:row.querySelector('[data-ev-inline-caption=text]').value};
      await action(name==='save-inline-caption'?'update-caption':'delete-caption',control);
    }
    else if(['add-caption','update-caption','delete-caption'].includes(name)){
      const index=name==='add-caption'?-1:state.selectedCue,next=changeVideoEditCaption(state.draft.subtitles.srt,index,name==='delete-caption'?null:state.caption);
      if(next===null){state.error=tr('captionInvalid');patch();return;}const start=state.caption.start;state.draft.subtitles.srt=next;state.draft.subtitles.enabled=Boolean(next);
      if(name==='update-caption'){
        const cues=videoEditCaptionCues(next),text=state.caption.text.trim();state.selectedCue=cues.findIndex(cue=>Math.abs(cue.start-state.caption.start)<.001&&Math.abs(cue.end-state.caption.end)<.001&&cue.text===text);
        if(state.selectedCue>=0)state.caption={...cues[state.selectedCue]};
      }else{state.selectedCue=-1;state.caption={start:state.caption.end,end:Math.min(state.work.source.duration,state.caption.end+2),text:''};}
      state.creatingCaption=false;changed('caption-'+name+'-'+index);syncCaptionEditor();if(name!=='delete-caption')seekSourceTime(start);
    }
    else if(name==='caption-cue'){const index=Number(control.dataset.evCueIndex),cue=videoEditCaptionCues(state.draft.subtitles.srt)[index];if(cue)selectCaption({...cue,index});}
    else if(name==='reset-color'){state.draft.color=copy(state.capabilities.defaults.color);state.draft.colorTransform=null;state.proposal=null;changed('color-reset');paint();}
    else if(name==='match')await matchColors();
    else if(name==='apply-match'){
      const context=state.proposal?.context,transform=state.proposal?.colorTransform||state.proposal?.proposal?.colorTransform;
      if(context?.workId!==state.work?.id||context.sourceId!==state.work.sourceId||context.referenceSourceId!==state.reference?.id||context.sourceTime!==state.matchSourceTime||context.referenceTime!==state.matchReferenceTime){invalidateMatch();patch();return;}
      if(transform){state.draft.color=copy(state.capabilities.defaults.color);state.draft.colorTransform=copy(transform);state.proposal=null;changed('color-match');paint();}
    }
    else if(name==='dismiss-match'){state.proposal=null;patchProposal();}
    else if(name==='folder'){const folder=await outputPicker.choose({initialPath:state.folder||state.capabilities?.outputDirectory||'',signal:events.signal});if(folder&&host){state.folder=folder;store();const input=host.querySelector('[data-ev-folder]');if(input)input.value=folder;}}
    else if(name==='trash-work')await mutateWork('trash',control.dataset.evId);
    else if(name==='restore-work')await mutateWork('restore',control.dataset.evId);
    else if(name==='delete-work'){deleteId=control.dataset.evId;openDialog('[data-ev-delete]');}
    else if(name==='confirm-delete'){const key=deleteId;deleteId='';await mutateWork('purge',key);}
  }
  function fieldInput(event){
    const element=event.target;if(!state.draft)return;
    if(element.matches('[data-ev-inline-caption]')){
      const row=element.closest('[data-ev-cue-index]'),save=row?.querySelector('[data-ev-action=save-inline-caption]');if(save)save.disabled=false;
    }
    else if(element.matches('[data-ev-field]')){
      const value=videoEditControlValue(element),path=element.dataset.evField;
      if(value!==undefined&&setVideoEditField(state.draft,path,value)){
        if(path==='subtitles.srt')state.selectedCue=-1;
        const paired=path==='crop.x'?'width':path==='crop.y'?'height':path==='crop.width'?'x':path==='crop.height'?'y':'';
        if(paired&&value>=0&&value<=1){
          const crop=state.draft.crop,position=path.endsWith('.x')||path.endsWith('.y');
          crop[paired]=position?Math.min(crop[paired],1-value):Math.min(crop[paired],Math.max(0,1-value));
          const peer=host.querySelector('[data-ev-field="crop.'+paired+'"]');if(peer)peer.value=String(Math.round(crop[paired]*100000)/1000);
        }
        if(path==='canvas.width'||path==='canvas.height'){
          const canvas=state.draft.canvas,peerName=path==='canvas.width'?'height':'width';
          if(value===null)canvas[peerName]=null;
          else if(canvas[peerName]===null){const ratio=hasSource()?state.work.source.width/state.work.source.height:16/9;canvas[peerName]=Math.max(64,Math.min(4096,Math.round((peerName==='height'?value/ratio:value*ratio)/2)*2));}
          const peer=host.querySelector('[data-ev-field="canvas.'+peerName+'"]');if(peer)peer.value=canvas[peerName]??'';
        }
        changed(path);
        if(path.startsWith('upscale.'))void ensureUpscale();
      }
    }
    else if(element.matches('[data-ev-caption-start]'))state.caption.start=Number(element.value);
    else if(element.matches('[data-ev-caption-end]'))state.caption.end=Number(element.value);
    else if(element.matches('[data-ev-caption-text]'))state.caption.text=element.value;
    else if(element.matches('[data-ev-preview-start]'))state.previewStart=Math.max(0,Number(element.value)||0);
    else if(element.matches('[data-ev-preview-duration]')){const entered=Number(element.value);state.previewDuration=Math.max(.1,Math.min(30,entered||4));if(entered>30)element.value=String(state.previewDuration);}
    else if(element.matches('[data-ev-source-time]')){state.matchSourceTime=Math.max(0,Number(element.value)||0);invalidateMatch();patch();}
    else if(element.matches('[data-ev-reference-time]')){state.matchReferenceTime=Math.max(0,Number(element.value)||0);invalidateMatch();patch();}
    else if(element.matches('[data-ev-folder]')){state.folder=element.value;store();}
  }
  async function filesChanged(event){
    const control=event.target,file=control.files?.[0];if(!file)return;
    try{
      if(control.matches('[data-ev-video-file]')){const target=pickerTarget;if(target&&workCurrentOrHome(target))await importVideoFile(file,target.purpose);}
      else if(control.matches('[data-ev-logo-file]')){if(file.size>(state.capabilities?.limits?.imageBytes||10*1024**2))throw new Error(tr('error'));const data=await bytes(file);await importLogo({name:file.name,dataUrl:'data:'+(file.type||'image/png')+';base64,'+base64(data)});}
      else if(control.matches('[data-ev-srt-file]')){
        if(file.size>256*1024)throw new Error(tr('srtLimit'));const data=await bytes(file),text=new TextDecoder('utf-8',{fatal:true}).decode(data).replace(/^\uFEFF/,'');
        if(text.length>(state.capabilities?.limits?.srtCharacters||64000))throw new Error(tr('srtLimit'));
        state.draft.subtitles.srt=text;state.draft.subtitles.enabled=true;changed('srt-import');paint();
      }
    }catch(problem){if(host){state.error=problem.message||tr('error');patch();}}
    finally{if(control.isConnected)control.value='';}
  }
  async function boot({restoreCurrent=false}={}){
    const own=epoch;state.loading=true;paint();
    try{
      const result=await api('/capabilities');if(!current(own))return;state.capabilities=result;
      await loadWorks();if(!current(own))return;state.loading=false;if(!restoreCurrent||!state.work)blankWork();entryInitialized=true;paint();
      const query=new URLSearchParams(host.ownerDocument.defaultView.location.hash.split('?')[1]||''),workId=query.get('work'),assetId=pendingAsset||query.get('asset');pendingAsset=null;
      if(videoEditIdentifier(workId))await readWork(workId);else if(videoEditIdentifier(assetId))await importAsset(assetId);else if(running(state.job))schedulePoll(state.job.id);
    }catch(problem){if(current(own)&&problem.name!=='AbortError'){state.loading=false;state.error=problem.message;paint();}}
  }
  function mount(target,{restoreCurrent=false}={}){
    const restore=restoreCurrent&&entryInitialized;unmount();if(!restore){if(state.work?.transient&&!state.dirty){opened=opened.filter(key=>key!==state.work.id);delete cache[state.work.id];}state.work=null;state.draft=null;state.job=null;state.dirty=false;state.error='';state.conflict=false;}
    host=target;epoch++;upscaleMounted=true;const Controller=host.ownerDocument.defaultView.AbortController;events=new Controller();requests=new Controller();const signal=events.signal;
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ev-action]');if(control&&!control.disabled)void action(control.dataset.evAction,control).catch(problem=>{if(host){state.error=problem.message;patch();}});},{signal});
    host.addEventListener('input',fieldInput,{signal});
    host.addEventListener('pointerdown',event=>{const popup=host.querySelector('.ev-preview-range[open]');if(popup&&!popup.contains(event.target))popup.open=false;},{signal});
    host.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&event.target.matches('[data-ev-inline-caption]')){event.preventDefault();const save=event.target.closest('[data-ev-cue-index]')?.querySelector('[data-ev-action=save-inline-caption]');if(save&&!save.disabled)void action('save-inline-caption',save).catch(problem=>{state.error=problem.message;patch();});}
      if(event.key==='Escape'){const popup=host.querySelector('.ev-preview-range[open]');if(popup){popup.open=false;event.preventDefault();}}
    },{signal});
    host.addEventListener('change',event=>{
      if(event.target.matches('[data-ev-preview-start],[data-ev-preview-duration]'))syncPreviewRange();
      else if(event.target.matches('input[type=file]'))void filesChanged(event);
      else if(event.target.matches('[data-ev-canvas]')){
        canvasPreset(event.target.value);
      }else if(event.target.matches('select[data-ev-field],input[type=checkbox][data-ev-field],input[type=color][data-ev-field]'))fieldInput(event);
    },{signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ev-search]')){const dialog=event.target.closest('dialog');dialog.querySelector('[data-ev-work-list]').innerHTML=renderVideoEditSavedRows(state,{query:event.target.value,trash:dialog.dataset.trash==='true'});}},{signal});
    host.addEventListener('submit',event=>{
      if(!event.target.matches('[data-ev-rename-form]'))return;event.preventDefault();const name=event.target.querySelector('[data-ev-name]').value.trim();if(!name)return;
      const own=epoch,serial=loadSerial;
      void(async()=>{if(state.work?.transient){state.work.name=name;state.dirty=true;store();if(await flush()&&current(own)&&serial===loadSerial){closeDialogs();syncTabs();patch();}return;}if(!await flush()||!current(own)||serial!==loadSerial)return;const workId=state.work.id;const result=await api('/works/'+workId,{method:'PUT',body:{expectedRevision:state.work.revision,name}});if(workCurrent(own,workId)&&serial===loadSerial){state.work=presentWork(result.work);await loadWorks();if(!workCurrent(own,workId)||serial!==loadSerial)return;closeDialogs();syncTabs();patch();}})().catch(problem=>{if(current(own)&&serial===loadSerial){state.error=problem.message;patch();}});
    },{signal});
    void boot({restoreCurrent:restore});
  }
  function unmount(){
    upscaleMounted=false;upscaler.invalidate();upscaleKey='';
    waveformController?.abort();waveformController=null;waveformKey='';waveformSerial++;
    store();invalidateMatch();epoch++;loadSerial++;clearTimeout(saveTimer);clearTimeout(pollTimer);saveTimer=null;pollTimer=null;uploadController?.abort();uploadController=null;if(uploadIdActive)void cancelUpload(uploadIdActive);uploadIdActive='';
    events?.abort();requests?.abort();outputPicker.cancel();region?.dispose();region=null;timeline?.destroy();timeline=null;recentCleanup?.();recentCleanup=null;videoPicker.unmount();logoPicker.unmount();mediaViewer.close();stoppedMedia();
    clearTimeout(saveTimer);saveTimer=null;
    host?.classList.remove('composer-start-host');host=null;state.loading=false;state.importing=false;state.saving=false;
  }
  async function openAsset(value){
    const assetId=typeof value==='string'?value:value?.assetId;if(!videoEditIdentifier(assetId))return false;
    if(!host){pendingAsset=assetId;navigate('edit/video?asset='+encodeURIComponent(assetId));return true;}
    if(!state.capabilities||state.loading&&!state.work){pendingAsset=assetId;return true;}
    return importAsset(assetId);
  }
  return {mount,unmount,openAsset,flush};
}
