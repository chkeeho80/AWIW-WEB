import { renameInPlace } from './rename-in-place.js';
import {workEscape as esc,workText,renderComposerWorkbar,paintComposerWorkbar} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {createImageEditSourcePicker} from './image-edit-source-picker.js';
import {createFolderPicker} from './folder-picker.js';
import {modelHubTarget} from './composer-hints.js';
import {createVideoEditPreview} from './edit-video-preview.js';
import {renderVideoEditStage,renderVideoEditEmpty,createVideoEditFilm,createVideoEditStage} from './edit-video-stage.js';
import {createEditVideoUpscale,videoEditUpscaleStatus,videoEditUpscaleWithDefaults} from './edit-video-upscale.js';
import {createVideoEditHistory,videoEditIdentifier,videoEditFingerprint,videoEditRenderFingerprint,videoEditMediaUrl,setVideoEditField,changeVideoEditCaption,videoEditCaptionCues} from './edit-video-state.js';
import {renderVideoEditDialogs,renderVideoEditSavedRows,videoEditResultState,editVideoText as tr} from './edit-video-view.js';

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
  let host=null,events=null,requests=null,epoch=0,loadSerial=0,saveTimer=null,pollTimer=null,savePromise=null,uploadController=null,uploadIdActive='',pickerTarget=null,pendingAsset=null,stageView=null,mediaKey='',deleteId='',livePreview=null,timeline=null,entryInitialized=false;
  const history=createVideoEditHistory();
  let waveformController=null,waveformKey='',waveformSerial=0;
  let upscaleKey='',upscaleMounted=false,admission=null;
  const state={work:null,draft:null,works:[],trash:[],tabs:[],capabilities:null,loading:false,dirty:false,saving:false,error:'',conflict:false,importing:false,importPercent:0,job:null,jobSettings:'',compare:'edit',tool:'arrange',panel:'source',selectedCue:-1,caption:{start:0,end:2,text:''},logo:null,previewStart:0,previewDuration:4,folder:typeof retained.folder==='string'?retained.folder:'',history,recovery:null,waveform:null};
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
      catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.upscaleError=tr('upscaleUnavailable');patch();}return;}
    }
    if(!workCurrent(own,workId))return;
    state.draft.upscale=videoEditUpscaleWithDefaults(state.draft.upscale);
    if(!state.draft.upscale.environmentId&&(state.panel==='upscale'||state.draft.upscale.enabled))state.draft.upscale.environmentId=state.upscaleEnvironments?.find(item=>item.defaultForNewWork)?.id||'';
    const environmentId=state.draft.upscale.environmentId;
    if(environmentId&&(force||upscaleKey!==environmentId)){upscaleKey=environmentId;await upscaler.load(environmentId);}
    else patch();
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
    clearTimeout(pollTimer);loadSerial++;
    state.work={id:'evd_'+id(),name:tr('newWork'),revision:0,sourceId:null,source:emptySource(),settings:copy(state.capabilities.defaults),transient:true};
    Object.assign(state,{draft:draftSettings(state.work.settings),dirty:false,saving:false,loading:false,error:'',conflict:false,recovery:null,logo:null,job:null,jobSettings:'',compare:'edit',tool:'arrange',panel:'source',selectedCue:-1,caption:{start:0,end:2,text:''}});updateWaveform();
    history.reset(state.draft);opened.push(state.work.id);syncTabs();
  }
  const store=()=>{
    if(state.work&&state.dirty)cache[state.work.id]={revision:state.work.revision,name:state.work.name,settings:copy(state.draft),...(state.work.transient?{transient:true}:{})};
    else if(state.work)delete cache[state.work.id];
    const entries=Object.entries(cache).slice(-32);
    try{storage?.setItem(STORAGE,JSON.stringify({opened:opened.filter(key=>key!==state.work?.id||!state.work?.transient||state.dirty),folder:state.folder,drafts:Object.fromEntries(entries),jobs}));}catch{/* Server saves remain available when browser storage is full. */}
  };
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
  function paint(){
    if(!host)return;
    timeline?.destroy();timeline=null;videoPicker.unmount();logoPicker.unmount();stoppedMedia();
    stageView?.destroy();stageView=null;
    host.innerHTML=renderVideoEditStage(state)+renderVideoEditDialogs(state)+
      '<input type="file" data-ev-video-file accept="video/*,.mp4,.mov,.mkv,.webm,.m4v" hidden><input type="file" data-ev-logo-file accept="image/png,image/jpeg,image/webp" hidden><input type="file" data-ev-srt-file accept=".srt,text/plain" hidden>';
    videoPicker.mount(host);logoPicker.mount(host);
    const liveEdit=(group,workId)=>(parts,{phase,key})=>{
      if(state.work?.id!==workId)return;
      clearTimeout(saveTimer);state.draft[group]={...parts};state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);
      if(phase==='commit')changed(key);else if(phase==='cancel'){store();if(state.dirty&&!state.conflict)saveTimer=setTimeout(()=>void flush(),700);patch();}else{livePreview?.update();stageView?.patch();}
    };
    const timelineHost=host.querySelector('[data-ev-timeline]'),timelineWorkId=state.work?.id;
    if(timelineHost&&hasSource())timeline=createVideoEditFilm({host:timelineHost,getState:()=>({source:state.work.source,settings:state.draft,currentTime:sourceTime(),disabled:state.loading||state.importing||state.conflict,selectedCue:state.selectedCue,waveform:state.waveform,panel:state.panel}),onSeek:seekSourceTime,onCaption:selectCaption,onTrim:liveEdit('trim',timelineWorkId),onAudio:liveEdit('audio',timelineWorkId)});
    if(state.work)stageView=createVideoEditStage({host,bridge:{state,fetcher,changed,action,ensureUpscale,importAsset,sourceTime,seek:seekSourceTime,
      edit:(change,key)=>{if(!state.draft)return;change(state.draft);changed(key);},
      live:()=>{state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);livePreview?.update();stageView?.patch();}}});
    patch();
  }
  // The top row is the work bar every Create and Edit page has: the name opens the open edits, New and Saved edits;
  // beside it stands whether this edit is saved.
  function patchBar(){
    const box=host?.querySelector('[data-evs-bar]');if(!box)return;
    const tool=(action,iconName,label)=>renderComposerIconButton({icon:iconName,label,attributes:'data-ev-action="'+action+'"',className:'composer-control-bare',disabled:state.loading||state.importing});
    const phase=state.saving?'saving':state.dirty?'pending':'saved',text=state.work&&!state.work.transient||state.dirty||state.saving?workText(phase==='saving'?'savingShort':phase==='pending'?'pendingShort':'savedShort'):'';
    paintComposerWorkbar(box,renderComposerWorkbar({kind:'edit-video',tabs:state.tabs,activeId:state.work?.id||'',newAttributes:'data-ev-action="new"',openAttributes:'data-ev-action="open"',
      tabAttributes:key=>'data-ev-action="open-work" data-ev-id="'+esc(key)+'"',closeAttributes:key=>'data-ev-action="close-work" data-ev-id="'+esc(key)+'"',
      statusHtml:'<span class="composer-work-saved" data-work-saved-text data-phase="'+phase+'"'+(text?'':' hidden')+'>'+esc(text)+'</span>',
      toolsHtml:state.work?tool('rename','pencil',tr('rename'))+(hasSource()?tool('source-assets','video',tr('replaceSource')):''):'',disabled:state.loading||state.importing}));
  }
  function patch(){
    if(!host)return;patchBar();
    for(const control of host.querySelectorAll('[data-ev-action=source-assets],[data-ev-action=source-file]'))control.disabled=state.loading||state.importing;
    const error=host.querySelector('[data-ev-error]');
    if(error){error.hidden=!state.error&&!state.conflict;error.innerHTML=esc(state.conflict?tr('conflict'):state.error)+(state.conflict?' '+button('reload',tr('reload')):'');}
    const recovery=host.querySelector('[data-ev-recovery]');
    if(recovery){recovery.hidden=!state.recovery;recovery.innerHTML=state.recovery?esc(tr('recovery'))+' '+button('restore-draft',tr('restoreDraft')):'';}
    if(!state.work)return;
    const admitting=Boolean(admission&&workCurrent(admission.epoch,admission.workId));state.admitting=admitting;
    patchMedia(videoEditResultState(state));timeline?.update();stageView?.patch();
  }
  function sourceTime(){const media=host?.querySelector('[data-ev-stage] video');return (media?.currentTime||0)+(['after','split'].includes(state.compare)?state.job?.result?.sourceStart||0:0);}
  function selectPanel(panel){
    if(!['source','frame','text','captions','color','audio','upscale'].includes(panel))return;
    state.panel=panel;if(panel!=='frame')state.tool='arrange';
    livePreview?.update();patch();if(panel==='upscale')void ensureUpscale();
  }
  function canvasPreset(value){
    if(!state.draft)return;
    const size={original:[null,null],portrait:[1080,1920],landscape:[1920,1080],square:[1080,1080],custom:[Math.max(64,Math.min(4096,Math.round((hasSource()?state.work.source.width:state.draft.canvas.width||1024)/2)*2)),Math.max(64,Math.min(4096,Math.round((hasSource()?state.work.source.height:state.draft.canvas.height||576)/2)*2))]}[value];
    if(!size)return;[state.draft.canvas.width,state.draft.canvas.height]=size;changed('canvas-preset');
  }
  function selectCaption(cue,seek=true){
    if(!cue)return;state.selectedCue=Number.isInteger(cue.index)?cue.index:-1;state.caption={start:cue.start,end:cue.end,text:cue.text};selectPanel('captions');if(seek)seekSourceTime(Math.max(state.draft.trim.start,cue.start));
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
    if(!selected){stage.innerHTML=renderVideoEditEmpty(state);return;}
    const media=host.ownerDocument.createElement('video');media.controls=false;media.loop=!edit;media.autoplay=!edit;media.playsInline=true;media.preload='metadata';media.src=selected;media.setAttribute('aria-label',tr(before?'original':'processed'));
    media.addEventListener('loadedmetadata',()=>{if(mediaKey!==key)return;const pending=media.dataset.evSourceSeek;try{media.currentTime=Math.min(Math.max(0,pending===undefined?alignedTime:Number(pending)),Math.max(0,media.duration-.001));}catch{}delete media.dataset.evSourceSeek;livePreview?.update();},{once:true});
    media.addEventListener('error',()=>{const node=host?.querySelector('[data-ev-player-error]');if(node){node.hidden=false;node.textContent=tr('mediaError');}});
    for(const event of ['timeupdate','seeked','loadedmetadata'])media.addEventListener(event,()=>{timeline?.update();if(event==='loadedmetadata')stageView?.layout();});
    stage.append(media);
    if(edit){const workId=state.work.id;livePreview=createVideoEditPreview({stage,media,playbackHost:host.querySelector('[data-ev-timeline-playback]')||host.querySelector('.ev-timeline-header'),compactPlayback:true,labels:tr,onSelect:(kind,target)=>{
      if(kind.startsWith('crop:'))selectPanel('frame');else if(kind==='caption'){const cues=videoEditCaptionCues(state.draft.subtitles.srt).map((cue,index)=>({...cue,index})),cue=cues[Number(target?.dataset.evCueIndex)]||cues.find(cue=>media.currentTime>=cue.start&&media.currentTime<cue.end);if(cue)selectCaption(cue,false);else selectPanel('captions');}else if(kind==='watermark')selectPanel('text');
    },getState:()=>({source:state.work.source,settings:state.draft,logo:state.logo,fonts:state.capabilities.fonts,tool:state.tool,disabled:state.loading||state.importing||state.conflict,panel:state.panel,subtool:'watermark',selectedCue:state.selectedCue}),onEdit:(parts,{phase,key})=>{
      if(state.work?.id!==workId)return;clearTimeout(saveTimer);if(parts)for(const [name,value]of Object.entries(parts))state.draft[name]=copy(value);
      state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);
      if(phase==='commit')changed(key);else if(phase==='cancel'){store();if(state.dirty&&!state.conflict)saveTimer=setTimeout(()=>void flush(),700);patch();}
    }});}
    const node=host.querySelector('[data-ev-player-error]');if(node)node.hidden=true;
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
    
    state.loading=true;state.error='';state.conflict=false;patch();
    try{
      const local=cache[workId],result=local?.transient?{work:{id:workId,name:local.name,revision:0,sourceId:null,settings:local.settings,transient:true}}:await api('/works/'+encodeURIComponent(workId));if(!current(own)||serial!==loadSerial)return false;
      const work=result.work;if(!work||work.id!==workId||!work.settings||work.sourceId&&!work.source)throw new Error(tr('sourceMissing'));
      if(state.work?.transient&&!state.dirty&&state.work.id!==work.id){opened=opened.filter(key=>key!==state.work.id);delete cache[state.work.id];}
      state.work=presentWork(work);state.draft=draftSettings(work.settings);state.dirty=work.transient===true;state.recovery=null;state.logo=null;state.job=null;state.jobSettings='';state.compare='edit';state.tool='arrange';state.selectedCue=-1;state.creatingCaption=false;updateWaveform();
      const recover=cache[work.id];if(recover?.settings){if(recover.revision===work.revision){state.draft=draftSettings(recover.settings);state.dirty=work.transient===true||videoEditFingerprint(state.draft)!==videoEditFingerprint(work.settings);}else state.recovery=copy(recover);}
      history.reset(state.draft);opened=[...opened.filter(key=>key!==work.id),work.id].slice(-16);syncTabs();paint();if(state.draft.upscale?.enabled)void ensureUpscale();
      const prior=work.latestJob||jobs[work.id];
      if(videoEditIdentifier(prior?.id)){
        try{state.jobSettings=prior.settings&&typeof prior.settings==='object'?videoEditRenderFingerprint({sourceId:prior.sourceId||work.sourceId,settings:prior.settings}):jobs[work.id]?.settings?videoEditRenderFingerprint(JSON.parse(jobs[work.id].settings)):'';}catch{state.jobSettings='';}
        jobs[work.id]={id:prior.id,settings:state.jobSettings,...(jobs[work.id]?.id===prior.id&&jobs[work.id]?.autoSave?{autoSave:jobs[work.id].autoSave}:{})};await pollJob(prior.id);if(current(own)&&state.work?.id===workId&&!running(state.job)&&state.compare!=='edit'){state.compare='edit';patch();}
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
    
    const own=epoch,workId=state.work?.id||'';state.importing=true;state.error='';patch();
    try{const result=await api('/sources',{method:'POST',body:{assetId}});if(!current(own)||(state.work?.id||'')!==workId)return false;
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
      await newSource(complete.source);
    }catch(problem){if(current(own)&&problem.name!=='AbortError'){state.error=problem.message;patch();}}
    finally{if(!finished&&uploadId)await cancelUpload(uploadId);if(uploadIdActive===uploadId)uploadIdActive='';if(current(own)){state.importing=false;uploadController=null;patch();}}
  }
  async function cancelUpload(uploadId){try{await api('/uploads/'+uploadId+'/cancel',{method:'POST',body:{},signal:null});}catch{/* An interrupted private upload may already have been removed. */}}
  // My signature as the watermark: the server draws it in its light or dark colour; "auto" reads the frame
  // under the watermark now on screen and the panel says which colour that gave.
  async function loadSignatures(){
    try{const response=await fetcher('/api/image-postprocessing/signatures');const data=await response.json();state.sigs=Array.isArray(data?.items)?data.items:[];}
    catch{state.sigs=[];}
  }
  function frameBrightness(){
    const video=host?.querySelector('[data-ev-stage] video'),mark=state.draft?.watermark;if(!video?.videoWidth||!mark)return null;
    const W=video.videoWidth,H=video.videoHeight,w=Math.max(8,Math.round(W*mark.width)),h=Math.max(8,Math.round(w*0.4)),x=Math.round((W-w)*mark.x),y=Math.round((H-h)*mark.y);
    try{const canvas=host.ownerDocument.createElement('canvas');canvas.width=32;canvas.height=16;const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(video,x,y,w,h,0,0,32,16);
      const data=context.getImageData(0,0,32,16).data;let total=0;for(let i=0;i<data.length;i+=4)total+=(0.2126*data[i]+0.7152*data[i+1]+0.0722*data[i+2])/255;return total/(data.length/4);}
    catch{return null;}
  }
  async function useSignature(id){
    if(!/^sig_[a-f0-9-]{36}$/.test(id||''))return false;
    const wanted=state.sigTone||'auto',lum=wanted==='auto'?frameBrightness():null,tone=wanted==='auto'?(lum!==null&&lum>0.55?'dark':'light'):wanted;
    const response=await fetcher('/api/image-postprocessing/signatures/'+encodeURIComponent(id)+'/layer',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({tone})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result?.error?.message||tr('error'));
    state.sigId=id;state.sigNote={tone,auto:wanted==='auto',lum};
    return importLogo({name:(result.name||'signature').slice(0,80)+'.png',dataUrl:result.dataUrl});
  }
  async function importLogo(body){
    if(!state.work)return false;const own=epoch,workId=state.work.id;
    state.importing=true;state.error='';patch();
    try{const result=await api('/images',{method:'POST',body});if(!workCurrent(own,workId))return false;
      state.logo=result.source;state.draft.watermark.imageSourceId=result.source.id;state.draft.watermark.type='image';state.draft.watermark.enabled=true;state.panel='text';changed('watermark-source');paint();return true;
    }catch(problem){if(workCurrent(own,workId)&&problem.name!=='AbortError'){state.error=problem.message;patch();}return false;}
    finally{if(workCurrent(own,workId)){state.importing=false;patch();}}
  }
  function changed(key=''){
    if(!state.work||!state.draft)return;
    history.capture(state.draft,{key});state.dirty=videoEditFingerprint(state.draft)!==videoEditFingerprint(state.work.settings);
    state.error='';state.recovery=null;store();clearTimeout(saveTimer);
    if(!state.conflict)saveTimer=setTimeout(()=>void flush(),700);
    if(state.compare==='after')state.compare='edit';patch();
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
  function previewRange(){
    const source=state.work?.source,trim=state.draft?.trim||{},range=Math.max(.01,Math.min(trim.end??source?.duration??30,source?.duration??30)-(trim.start||0));
    state.previewStart=Math.max(0,Math.min(Number(state.previewStart)||0,range-.01));
    state.previewDuration=Math.max(.01,Math.min(Number(state.previewDuration)||4,30,range-state.previewStart));
  }
  async function render(mode){
    if(!hasSource()||running(state.job)||state.importing||admission)return;
    previewRange();
    const own=epoch,serial=loadSerial,workId=state.work.id,ticket={epoch:own,workId};admission=ticket;patch();
    try{
      const saved=await flush();if(!workCurrent(own,workId)||serial!==loadSerial)return;
      if(!saved){state.error=state.error||tr('saveBeforeRender');return;}
      const settings=videoEditRenderFingerprint({sourceId:state.work.sourceId,settings:state.draft}),start=mode==='preview'?state.previewStart:0,autoSave=mode==='export'?{name:state.work.name,...(state.folder?{folder:state.folder}:{})}:null;state.error='';
      const result=await api('/works/'+workId+'/render',{method:'POST',body:{mode,expectedRevision:state.work.revision,requestId:id(),...(mode==='preview'?{start,duration:state.previewDuration}:{})}});
      if(!current(own))return;jobs[workId]={id:result.job.id,settings,start,...(autoSave?{autoSave}:{})};store();
      if(!workCurrent(own,workId))return;state.job=result.job;state.jobSettings=settings;patch();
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
    if(name==='source-assets')openPicker();else if(name==='source-file')openFile();
    else if(name==='logo-signatures'){state.sigOpen=!state.sigOpen;if(state.sigOpen&&!state.sigs)await loadSignatures();paint();}
    else if(name==='logo-sig-tone'){state.sigTone=control.dataset.evValue;paint();if(state.sigId)await useSignature(state.sigId);}
    else if(name==='logo-signature')await useSignature(control.dataset.evId);
    else if(name==='logo-assets'){state.sigId=null;state.sigNote=null;openPicker('logo','image');}else if(name==='logo-file'){state.sigId=null;state.sigNote=null;host.querySelector('[data-ev-logo-file]').click();}
    else if(name==='open')await openSaved();else if(name==='open-work'){if(await readWork(control.dataset.evId))closeDialogs();}
    else if(name==='saved-view')await openSaved(control.dataset.evTrash==='true');
    else if(name==='dismiss')closeDialogs();
    else if(name==='new'){const own=epoch,serial=loadSerial;if(await flush()&&current(own)&&serial===loadSerial){blankWork();paint();}}
    else if(name==='close-work'){
      const own=epoch,serial=loadSerial,active=control.dataset.evId===state.work?.id;if(!active&&cache[control.dataset.evId]?.transient){state.error=tr('savingFailed');patch();return;}
      if(active&&!await flush()||!current(own)||serial!==loadSerial)return;const closingId=active?state.work?.id:control.dataset.evId;
      opened=opened.filter(key=>key!==closingId);if(active)blankWork();syncTabs();paint();
    }
    else if(name==='undo'||name==='redo'){const position=sourceTime(),value=history[name](state.draft);if(value){state.draft=value;if(!videoEditCaptionCues(value.subtitles.srt)[state.selectedCue])state.selectedCue=-1;state.dirty=videoEditFingerprint(value)!==videoEditFingerprint(state.work.settings);store();clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush(),700);paint();restorePlayhead(position);}}
    else if(name==='save')await flush();
    else if(name==='rename'){if(!renameInPlace(host.querySelector('[data-cwb-pill]'),{value:state.work?.name||'',label:tr('name'),onKeep:next=>{const form=host.querySelector('[data-ev-rename-form]');form.querySelector('[data-ev-name]').value=next;form.requestSubmit();}}))openDialog('[data-ev-rename]');}
    else if(name==='reload'){delete cache[state.work.id];await readWork(state.work.id,{discard:true});}
    else if(name==='restore-draft'&&state.recovery){state.draft=copy(state.recovery.settings);state.recovery=null;changed('restore');paint();}
    else if(name==='select-tool'){livePreview?.finish();state.compare='edit';selectPanel(control.dataset.evPanel);}
    else if(name==='canvas-preset')canvasPreset(control.dataset.evValue);
    else if(name==='setting-choice'){
      const path=control.dataset.evPath;if(!['canvas.fit','watermark.type','output.format','output.quality','output.fps'].includes(path))return;
      const raw=control.dataset.evValue,type=control.dataset.evValueType,value=type==='null'?null:type==='number'?Number(raw):raw;
      if(type==='number'&&!Number.isFinite(value))return;
      if(setVideoEditField(state.draft,path,value)){changed(path);}
    }
    else if(name==='upscale-refresh')await ensureUpscale(true);
    else if(name==='upscale-toggle'){
      state.draft.upscale=videoEditUpscaleWithDefaults(state.draft.upscale,state.upscaleCatalog);state.draft.upscale.enabled=!state.draft.upscale.enabled;
      if(state.draft.upscale.enabled){const own=epoch,workId=state.work.id;await ensureUpscale();if(!workCurrent(own,workId))return;}
      changed('upscale-enabled');
    }
    else if(name==='upscale-engine'&&['seedvr2','rtx-vsr'].includes(control.dataset.evEngine)){
      state.draft.upscale=videoEditUpscaleWithDefaults({...state.draft.upscale,engine:control.dataset.evEngine},state.upscaleCatalog);changed('upscale-engine');
    }
    else if(name==='upscale-preview'){
      const own=epoch,workId=state.work.id;state.draft.upscale=videoEditUpscaleWithDefaults({...state.draft.upscale,enabled:true},state.upscaleCatalog);await ensureUpscale();if(!workCurrent(own,workId))return;
      previewRange();changed('upscale-preview');if(videoEditUpscaleStatus(state).previewReady)await render('preview');
    }
    else if(name==='upscale-hub'){const environmentId=state.draft.upscale?.environmentId||'',rtx=state.draft.upscale?.engine==='rtx-vsr';navigate('comfy/'+(rtx?'workspace?'+new URLSearchParams({setup:'nodes',environmentId,returnTo:'edit/video'}):modelHubTarget({environmentId,bundleId:'seedvr2',returnTo:'edit/video'})));}
    else if(name==='after'||name==='edit'){livePreview?.finish();state.compare=name;patch();}
    else if(name==='crop-tool'||name==='move-tool'){if(!hasSource())return;livePreview?.finish();state.compare='edit';state.tool=name==='crop-tool'?'crop':'arrange';state.panel='frame';patch();}
    else if(name==='reset-crop'){state.draft.crop=copy(state.capabilities.defaults.crop);changed('reset-crop');}
    else if(name==='reset-caption-position'){state.draft.subtitles.position=null;changed('reset-caption-position');}
    else if(name==='trim-start-here'||name==='trim-end-here'){
      if(!hasSource())return;
      const player=host.querySelector('[data-ev-stage] video'),offset=['after','split'].includes(state.compare)?state.job?.result?.sourceStart||0:0,time=(player?.currentTime||0)+offset;
      if(name==='trim-start-here')state.draft.trim.start=Math.max(0,Math.min(time,(state.draft.trim.end??state.work.source.duration)-.01));
      else state.draft.trim.end=Math.max(state.draft.trim.start+.01,Math.min(state.work.source.duration,time));changed('trim-playhead');
    }
    else if(name==='preview'||name==='export')await render(name);
    else if(name==='stop')await stop();
    else if(name==='save-asset')await saveAsset();
    else if(name==='result-asset')navigate('assets/videos?asset='+encodeURIComponent(control.dataset.evId));
    else if(name==='srt-file')host.querySelector('[data-ev-srt-file]').click();
    else if(name==='caption-cue'){const index=Number(control.dataset.evCueIndex),cue=videoEditCaptionCues(state.draft.subtitles.srt)[index];if(cue)selectCaption({...cue,index});}
    else if(name==='reset-color'){state.draft.color=copy(state.capabilities.defaults.color);changed('color-reset');}
    else if(name==='folder'){const folder=await outputPicker.choose({initialPath:state.folder||state.capabilities?.outputDirectory||'',signal:events.signal});if(folder&&host){state.folder=folder;store();patch();}}
    else if(name==='trash-work')await mutateWork('trash',control.dataset.evId);
    else if(name==='restore-work')await mutateWork('restore',control.dataset.evId);
    else if(name==='delete-work'){deleteId=control.dataset.evId;openDialog('[data-ev-delete]');}
    else if(name==='confirm-delete'){const key=deleteId;deleteId='';await mutateWork('purge',key);}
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
    host.addEventListener('change',event=>{if(event.target.matches('input[type=file]'))void filesChanged(event);},{signal});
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
    store();epoch++;loadSerial++;clearTimeout(saveTimer);clearTimeout(pollTimer);saveTimer=null;pollTimer=null;uploadController?.abort();uploadController=null;if(uploadIdActive)void cancelUpload(uploadIdActive);uploadIdActive='';
    events?.abort();requests?.abort();outputPicker.cancel();stageView?.destroy();stageView=null;timeline?.destroy();timeline=null;videoPicker.unmount();logoPicker.unmount();stoppedMedia();
    clearTimeout(saveTimer);saveTimer=null;
    host=null;state.loading=false;state.importing=false;state.saving=false;
  }
  async function openAsset(value){
    const assetId=typeof value==='string'?value:value?.assetId;if(!videoEditIdentifier(assetId))return false;
    if(!host){pendingAsset=assetId;navigate('edit/video?asset='+encodeURIComponent(assetId));return true;}
    if(!state.capabilities||state.loading&&!state.work){pendingAsset=assetId;return true;}
    return importAsset(assetId);
  }
  return {mount,unmount,openAsset,flush};
}
