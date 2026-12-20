import { recordTabs } from './records-presentation.js';
import { createComponentPreferences, assetLeavesWithComponents } from './component-preferences.js';
import { createComposerWorkStore } from './composer-work-store.js';
import { bindReminiqueComposer } from './reminique-pair-draft.js';
import { createLazyWorkspace, createWorkspacePreparation, loadPart, loadWorkspaceStyles } from './lazy-workspace.js';
import { createStartupDiagnostics } from './startup-diagnostics.js';
import { createUtilityWorkspaces } from './utility-workspaces.js';
import { closeRatings, openRatings, promptRatingsOnce } from '../ui/parts/civitai/ratings.ts';
import { contentRatings } from '../ui/data/civitai-settings.ts';
import { createAppUpdateIndicator } from './app-updates.js';
import { appUpdates } from '../ui/data/app-updates.ts';
import { followServerLanguage } from '../ui/data/app-language.ts';
import { resetPanelSizes } from './panel-size-preferences.js';
import { createFolderPicker } from './folder-picker.js';
import { t, getLocale, translateDocument } from '../shared/i18n.js';
import './locales/shell.js';
import { categories, categoryName, leafName, navigationTitles, navigationGroups, canonicalWorkspaceRoute } from './shell-navigation.js';
import { createAssetNavigation, readAssetRoute } from './asset-navigation.js';
import { createGlobalTaskStatus } from './global-task-status.js';
import { createSidebar, sidebarMobileViewport } from './sidebar.js';
import { createHomeWorkspace } from './home-workspace.js';
import { createShellSearch } from './shell-search.js';
import { renderModelLibraryTabs, libraryNavigationLeaves } from './library-navigation.js';
import { createResourceMonitor } from './resource-monitor.js';
import { createComfyStatus } from './comfy-status.js';
import { createComfyOffNotice } from './comfy-off-notice.js';
import { engineState, engineStateOfEnvironment, engineStateOfRow, reportEngine, reportRuntime, watchEngine } from './comfy-engine.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { LEAVES as comfyLeaves } from '../ui/screens/comfy/view.ts';
import { initializeMotionPreference, setMotionReduced, isMotionReduced } from './motion.js';
import { mountCompanion } from './reminique-companion.js';
import { bindCreateWashCarry } from './stage-motion.js';
import { createRouteTransition, routeMotionKind } from './route-transition.js';
import { createNotifications } from './notifications.js';
import { mountShellPresentation } from './shell-presentation.js';
import { mountComposerTooltips } from './composer-controls.js';
import { mountMcpOperationApprovals } from './mcp-operation-approvals.js';
import { mountCivitaiVisitLinks } from '../shared/civitai-visit-links.js';
import { renderIcon as icon, renderNavigationIcon } from './icons.js';
import { pageZoom } from './ui-geometry.js';
import { escapeHtml } from './html-escape.js';

initializeMotionPreference();
bindCreateWashCarry();
const startupDiagnostics=createStartupDiagnostics({readRoute:()=> '#'+canonicalWorkspaceRoute(location.hash)});
const shellPresentation = new AbortController();
mountShellPresentation(document, shellPresentation.signal);
mountComposerTooltips(document, shellPresentation.signal);
mountCivitaiVisitLinks({ signal: shellPresentation.signal });
const mcpOperationApprovals = mountMcpOperationApprovals();

const $ = (selector) => document.querySelector(selector);
const notifications = createNotifications({host:$('#toast'),getBottomOffset:()=>{
  // A Create page's composer floats above the window's bottom edge: stand clear of the whole composer.
  const dock = document.querySelector('[data-sf-composer]');
  // Boxes and the window height are in screen pixels; the offset is a page length, so both are divided by the page zoom.
  const zoom = pageZoom(), high = window.innerHeight / zoom;
  if (dock?.offsetHeight) return Math.max(16, high - dock.getBoundingClientRect().top / zoom + 12);
  const footer = document.querySelector('.composer-execution, .settings-form-actions');
  const bounds = footer?.getBoundingClientRect();
  return bounds?.height && bounds.bottom >= window.innerHeight - 1 ? high - bounds.top / zoom + 12 : 16;
}});
const toast = notifications.show;
const state = {category:'assets',leaf:'models',navOpen:false,lastLeaves:{}};
const componentPreferences = createComponentPreferences({onChange:componentsPreferenceChanged});
// Hidden leaves keep their routes for saved links but leave the sidebar.
const visibleLeaves = category => category.id === 'assets' ? libraryNavigationLeaves(assetLeavesWithComponents(category.leaves, componentPreferences.get().visible)) : category.leaves.filter(leaf => !leaf[3]?.hidden);
let mountedRoute='',mountedUtilityQuery='',homeNavigationHash='';
// Create and Edit keep the current work while this application window is running.
// A fresh application document starts each category with a clean editor;
// durable saved works remain available from the work picker.
const visitedWorkRoutes=new Set();
const assetNavigation=createAssetNavigation({location,history,apply:applyAssetRoute});
const showModel=(id,options={})=>assetNavigation.show({type:'model',id},options);
let mediaNavigationSequence=0;
async function showImage(id,options={}){
  const sequence=++mediaNavigationSequence,fromHash=location.hash;
  let type=options.mediaType;
  if(!['image','video','audio'].includes(type)){
    try{
      const response=await fetch('/api/gallery/images/'+encodeURIComponent(id),{headers:{Accept:'application/json'}});
      const data=await response.json();if(!response.ok)throw new Error(data.error?.message||'Media could not be opened.');
      type=['video','audio'].includes(data.mediaType)?data.mediaType:'image';
    }catch(error){if(sequence===mediaNavigationSequence&&location.hash===fromHash)toast(error.message,{kind:'error'});return;}
  }
  if(sequence===mediaNavigationSequence&&location.hash===fromHash)assetNavigation.show({type,id},options);
}
function navigate(category, leaf) {
  const route = canonicalWorkspaceRoute(leaf ? category + '/' + leaf : category);
  if (location.hash === '#' + route) assetNavigation.sync({force:true}); else location.hash = route;
}
const composerWorkStore = createComposerWorkStore();
// A prompt found elsewhere (a model's trigger words, a Civitai picture) goes straight to where pictures are made.
const promptToImage=draft=>{const text=String(draft?.positive||'').trim();if(text)imageComposer.openPrompt({text,negativePrompt:String(draft?.negative||'')});};
const homeWorkspace=createHomeWorkspace({navigate,openMedia:showImage,start:(kind,text)=>{
  if(!text){navigate('composer',kind);return;}
  navigate('composer',kind+'?'+new URLSearchParams({newWork:'1',idea:text}));
}});
const shellSearch=createShellSearch({navigate,openMedia:showImage});
document.addEventListener('awiw:outdated-build',()=>toast(t('shell.workspaceUpdated'),{kind:'error'}));
const lazyWorkspaceOptions = {text:key=>t('shell.'+key),onError:message=>toast(message,{kind:'error'}),onReady:()=>startupDiagnostics.workspaceReady()};
// Render-only workspaces use the same first-paint/retry owner as composers.
// Their module graph and stylesheet group must not block the initial shell.
const renderOnMount = workspace => ({...workspace,mount:(target,...args)=>{
  target.innerHTML=workspace.render(...args);return workspace.mount(target,...args);
}});
const imageWorkspaceStyles=['/src/composer-image.css','/src/image-editor.css','/src/image-postprocessing.css','/src/image-edit-source-picker.css','/src/composer-lora-picker.css','/src/prompt-ai.css','/src/studio-image.css','/src/create-studio-v2.css','/src/create-stage-frame.css','/src/edit-workbench.css','/src/edit-studio-v2.css','/src/edit-stage-frame.css','/src/edit-ai-stage.css','/src/composer-loras.css','/src/image-signature.css'];
const videoWorkspaceStyles=['/src/composer-video.css','/src/composer-video-moves.css','/src/video-ideas.css','/src/composer-video-upscale.css','/src/composer-video-assets.css','/src/composer-video-audio.css','/src/composer-video-workbench.css','/src/image-edit-source-picker.css','/src/composer-lora-picker.css','/src/studio-video.css','/src/video-studio-v2.css','/src/composer-loras.css','/src/create-stage-frame.css'];
const prepareWorkspace = createWorkspacePreparation();
const videoComposer = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./composer-video.js'),create:module=>module.createVideoComposer({icon,escapeHtml,toast,navigate,openWorkflow:data=>comfy.openWorkflow(data)}),styles:videoWorkspaceStyles});
const videoEditor = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./edit-video.js'),create:module=>module.createVideoEditor({icon,escapeHtml,toast,navigate}),styles:['/src/edit-video-stage.css','/src/image-edit-source-picker.css','/src/image-signature.css']});
// (What the canvases made, as a space of the library of its own. It took the place of the production flow screen, which is gone.)
// Library › Images as one table (library-table.js). The three-column screen stays as the tidy screen; which of the two opens is remembered.
let imagesSurface='';
// A picture asked for from another screen: the table opens it once it is there, and says when it was put away.
const tableDoor={want:'',open:null,close:null,closed:()=>{if(readAssetRoute(location.hash).target)assetNavigation.changed(null,{replace:true});}};
const libraryTable = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-table.js'),create:module=>module.createLibraryTable({escapeHtml,toast,openImage:data=>imageComposer.openImage(data),openVideo:data=>videoComposer.openImage(data),openPromptReference:data=>imageComposer.openPhoto(data),door:tableDoor,openCreate:()=>navigate('composer','image'),openModel:id=>showModel(id,{fromDetail:true}),openMotion:data=>motionComposer.openAsset(data),openStudio:data=>studio.open(data),openWorkflow:data=>comfy.openWorkflow(data),openMetadataWorkflow:data=>comfy.openMetadataWorkflow(data),openImageSettings:data=>imageComposer.openSettings(data)}),styles:['/src/library-table.css','/src/reminique.css']});
// Library › Videos is one film (library-reel.js); the three-column screen is no longer used for videos.
const reelDoor={want:'',open:null,close:null};
const libraryReel = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-reel.js'),create:module=>module.createLibraryReel({escapeHtml,toast,door:reelDoor,openEdit:data=>videoEditor.openAsset(data),openMotion:data=>motionComposer.openAsset(data),sendVideo:data=>videoComposer.receiveVideo(data),openSettings:data=>videoComposer.openSettings(data),openWorkflow:data=>comfy.openWorkflow(data),openModel:id=>showModel(id,{fromDetail:true}),openPrompt:promptToImage,onDetailChange:assetNavigation.changed}),styles:['/src/library-reel.css','/src/reminique.css']});
// Library › Models as a dial (library-dial.js).
const dialDoor={want:'',aux:false,open:null,close:null};
const libraryDial = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-dial.js'),create:module=>module.createLibraryDial({escapeHtml,toast,door:dialDoor,openImage:id=>showImage(id,{fromDetail:true}),openPrompt:promptToImage,openLora:data=>comfy.openLora(data),openSearch:q=>handToSearch(q),onDetailChange:assetNavigation.changed,
    navigate,chooseFolder:request=>appFolders.choose(request)}),styles:['/src/library-dial.css']});
const libraryCanvas = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-canvas.js'),create:module=>module.createLibraryCanvas({icon,escapeHtml}),styles:['/src/library-canvas.css']});
// Library › Music & voice as one wave (library-disc.js); the three-column screen is no longer used for sounds.
const discDoor={want:'',open:null,close:null};
const libraryDisc = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-disc.js'),create:module=>module.createLibraryDisc({escapeHtml,toast,door:discDoor,openMusic:data=>musicComposer.openAsset(data),openVoice:data=>voiceComposer.openAsset(data),openWorkflow:data=>comfy.openWorkflow(data),onDetailChange:assetNavigation.changed}),styles:['/src/library-reel.css','/src/library-disc.css','/src/reminique.css']});
const characterAssets = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-lineup.js'),create:module=>module.createLibraryLineup({escapeHtml,toast}),styles:['/src/library-lineup.css']});
const imageComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('composer-works'),
  load:()=>import('./composer-image.js'),create:module=>module.createImageComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore,receiveCharacterEdit:data=>characterStudio.receiveEditedAsset(data),openWorkflow:data=>comfy.openWorkflow(data),openVideo:data=>videoComposer.openImage(data)}),styles:imageWorkspaceStyles});
bindReminiqueComposer(value=>imageComposer.invoke('openRecommendedPair',value));
const memorySpace = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./reminique-space.js'),create:module=>module.createMemorySpace({escapeHtml}),
  styles:['/src/reminique.css','/src/reminique-space.css']});
const synaviqueWorkspace = createLazyWorkspace({...lazyWorkspaceOptions,
  prepare:()=>prepareWorkspace('synavique'),
  load:()=>import('./synavique-talk.js'),create:module=>module.createSynaviqueWorkspace({icon,escapeHtml,toast,navigate}),styles:['/src/synavique-talk.css']});
const characterStudio = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./character-studio.js'),create:module=>module.createCharacterStudio({icon,escapeHtml,toast,navigate,openMedia:showImage,openImageEdit:async data=>{const {createCharacterEditSession}=await import('./character-edit-session.js'),characterEdit=createCharacterEditSession(data);return imageComposer.openImage({assetId:characterEdit.context.sourceAssetId,environmentId:characterEdit.context.environmentId,name:characterEdit.context.characterName,characterEdit});}}),
  styles:['/src/character-studio.css','/src/character-studio-v2.css','/src/character-stage.css','/src/character-room.css','/src/create-stage-frame.css','/src/composer-lora-picker.css','/src/composer-loras.css']});
// Director is its canvas; Stories sits beside it until it moves inside.
const directorStories=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-stories.js'),create:module=>module.createDirectorStories({escapeHtml,toast,navigate}),styles:['/src/director-stories.css']});
// Film and Canvas are two views of one workspace (the same canvas, as a film or as its cards): kept here to switch between them in place.
let directorCanvasViews=null;
const directorCanvas=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-canvas.js'),create:module=>(directorCanvasViews=module.createDirectorCanvas({icon,escapeHtml,toast,navigate})),styles:['/src/director-canvas.css']});
const musicComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('composer-works'),
  load:()=>import('./composer-music.js'),create:module=>module.createMusicComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore,openWorkflow:data=>comfy.openWorkflow(data)}),styles:['/src/composer-music.css','/src/studio-music.css','/src/writing-studio-v2.css','/src/music-waveform-view.css','/src/create-stage-frame.css']});
const voiceComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('voice'),
  load:()=>import('./composer-voice.js'),create:module=>module.createVoiceComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore}),styles:['/src/composer-voice.css','/src/writing-studio-v2.css','/src/music-waveform-view.css','/src/create-stage-frame.css']});
const motionComposer = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./composer-motion.js'),create:module=>module.createMotionComposer({escapeHtml,icon,toast,navigate,workStore:composerWorkStore,sendVideo:data=>videoComposer.receiveVideo(data)}),styles:['/src/image-edit-source-picker.css','/src/composer-motion.css','/src/create-stage-frame.css']});
// What the shell hands every new Civitai screen: the page mark and the start-up report.
const civitaiContext={pageClass:(name,on)=>document.body.classList.toggle(name,on),ready:()=>startupDiagnostics.workspaceReady()};
// Civitai › Search (ui/screens/civitai-search): loaded on first use; leaving while it loads mounts nothing. Other screens hand it words.
const civitaiSearch=(()=>{let shown=0,screen=null;return {
  mount(target){const own=++shown;loadPart(()=>import('../ui/screens/civitai-search/index.ts')).then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,{...civitaiContext,toast,navigate,openPrompt:promptToImage,openModel:showModel,chooseFolder:request=>appFolders.choose(request)});}).catch(error=>{if(own===shown&&!error.outdated)toast(error.message,{kind:'error'});});},
  unmount(){shown++;screen?.unmount();}};})();
const handToSearch=q=>loadPart(()=>import('../ui/screens/civitai-search/index.ts')).then(module=>{module.openSearch(q);navigate('civitai','search');}).catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});});
let studioInstance;
const lazyStudio=createLazyWorkspace({...lazyWorkspaceOptions,load:()=>import('./civitai-studio.js'),create:module=>{
  studioInstance=module.createCivitaiStudio({icon,escapeHtml,toast,navigate,openGallery:id=>id?showImage(id,{mediaType:'image'}):navigate('assets/images')});return renderOnMount(studioInstance);
},styles:['/src/civitai-studio.css','/src/studio-civitai-publishing.css']});
const studio={...lazyStudio,open:data=>lazyStudio.invoke('open',data),setContentRatings:()=>studioInstance?.setContentRatings()};
// ComfyUI (ui/screens/comfy, all six leaves since 2026-12-20). The workflow, LoRA and picture-record handoffs from the make
// and asset screens wait in the workspace (ui/screens/comfy-workspace/handoff.ts), which then opens; a refused one says why and stays here.
const handToComfy=(hand,data)=>loadPart(()=>import('../ui/screens/comfy/index.ts')).then(module=>{const leaf=module[hand](data,toast);if(leaf)navigate('comfy',leaf);}).catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});});
const comfy={openLora:data=>handToComfy('handLora',data),openWorkflow:data=>handToComfy('handWorkflow',data),openMetadataWorkflow:data=>handToComfy('handDraft',data)};
// The LoRA dial of Create › Image, for the ComfyUI new workflow window: one request at a time; a swap closes it after one pick.
let comfyLoraDial=null,comfyLoraRequest=null;
async function chooseComfyLora(request){
  if(!comfyLoraDial){
    const [module]=await Promise.all([loadPart(()=>import('./composer-lora-picker.js')),loadWorkspaceStyles(document,['/src/composer-lora-picker.css'])]);
    comfyLoraDial??=module.createComposerLoraPicker({escapeHtml,getSelectedNames:()=>comfyLoraRequest?.selected()||[],onAdd:row=>{const asked=comfyLoraRequest;asked?.onAdd(row);if(asked?.single)comfyLoraDial.close();}});
  }
  comfyLoraRequest=request;comfyLoraDial.open({host:document.body,environmentId:request.environmentId,files:request.files,model:request.model});
}
// What the shell (ui/screens/comfy/index.ts ComfyContext) gets from this shell:
const comfyContext={toast,navigate,chooseFolder:request=>appFolders.choose(request),
  engine:{state:engineState,ofEnvironment:engineStateOfEnvironment,ofRow:engineStateOfRow,report:reportEngine,reportRuntime,watch:watchEngine},
  environmentsChanged:()=>void componentPreferences.refresh({force:true}),environmentSelected:(id,name)=>comfyStatus.setEnvironment(id,name,{followDefault:!id}),
  loading:label=>createWorkspaceLoading({document,label}),pageClass:(name,on)=>document.body.classList.toggle(name,on),
  placeCanvas:element=>$('#workspace-content').after(element),
  chooseAsset:request=>chooseAsset(request),chooseLora:request=>void chooseComfyLora(request).catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});})};
const newComfyLeaves=new Set(comfyLeaves);
const newComfy=(()=>{let shown=0,screen=null;return {
  mount(target,leaf,params){const own=++shown;loadPart(()=>import('../ui/screens/comfy/index.ts')).then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,comfyContext,leaf,params);}).catch(error=>{if(own===shown&&!error.outdated)toast(error.message,{kind:'error'});});},
  unmount(){shown++;screen?.unmount();}};})();
const appUpdateIndicator = createAppUpdateIndicator();
// The app's one folder window, inside the page: settings and the ComfyUI screens choose folders in it.
const appFolders=createFolderPicker({esc:escapeHtml,icon,inApp:true});
// The app's asset window, for Settings (YouTube upload: videos) and the ComfyUI workspace (From a picture: pictures with a
// workflow). One window per kind, since its kind is fixed when it is made; the newest request wins and the one before gets null.
// With `use`, the window stays open while the screen works with the chosen asset: true closes it, false keeps it open with
// "could not open", null keeps it open quietly (the window's own onChoose rule); the promise then answers null on close.
let localAi=null,assetChosen=null,assetWords=null,assetUse=null;
const assetPickers=new Map();
async function chooseAsset({mediaType='video',workflowFilter='',words,use=null}){
  const kind=`${mediaType}:${workflowFilter}`;
  if(!assetPickers.has(kind)){
    const [module]=await Promise.all([loadPart(()=>import('./image-edit-source-picker.js')),loadWorkspaceStyles(document,['/src/image-edit-source-picker.css'])]);
    if(!assetPickers.has(kind)){
      const host=document.createElement('div');host.hidden=true;document.body.append(host);
      const settle=value=>{const resolve=assetChosen;assetChosen=null;resolve?.(value);return Boolean(resolve);};
      const picker=module.createImageEditSourcePicker({escapeHtml,icon,assetsOnly:true,...(mediaType==='video'?{assetMediaType:'video'}:{}),...(workflowFilter?{workflowFilter}:{}),dialogContainer:()=>document.body,
        getMessage:(key,values)=>assetWords?.(key,values),onChoose:value=>assetUse?assetUse(value):settle(value),onAssetsClose:()=>settle(null),onError:message=>{if(message)toast(message,{kind:'error'});}});
      picker.mount(host);assetPickers.set(kind,picker);
    }
  }
  assetWords=words;assetUse=use;assetChosen?.(null);
  return new Promise(resolve=>{assetChosen=resolve;assetPickers.get(kind).openAssets();});
}
// What the settings screen (ui/screens/settings/index.ts SettingsContext) gets from this shell. The size, motion and
// panel widths stay in this browser (their old owners here).
const settingsContext={toast,navigate,chooseAsset,origin:()=>location.origin,goTo:address=>location.assign(address),
  chooseFolder:request=>appFolders.choose(request),
  openLocalAi:()=>void loadPart(()=>import('./composer-ai-setup.js')).then(module=>{localAi?.close({notify:false,restoreFocus:false});localAi=module.createComposerAiSetup({toast});localAi.open();}).catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});}),
  screen:{scale:()=>window.awiwUiScale.snapshot(),setScale:value=>window.awiwUiScale.set(value),reducedMotion:()=>isMotionReduced(),setReducedMotion:reduced=>setMotionReduced(reduced),resetPanels:()=>resetPanelSizes()}};
const utilities = createUtilityWorkspaces({...lazyWorkspaceOptions,toast,navigate,settingsContext,
  onPhase:phase=>startupDiagnostics.workspacePhase(phase)});
// Civitai › Updates (ui/screens/civitai-updates): loaded on first use; leaving while it loads mounts nothing.
const updates=(()=>{let shown=0,screen=null;return {
  mount(target){const own=++shown;loadPart(()=>import('../ui/screens/civitai-updates/index.ts')).then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,civitaiContext);}).catch(error=>{if(own===shown&&!error.outdated)toast(error.message,{kind:'error'});});},
  unmount(){shown++;screen?.unmount();}};})();
// Civitai › Curate (ui/screens/civitai-curate): loaded on first use; leaving while it loads mounts nothing. It hands
// words to Search, a picture's words to Create and a library model to Assets.
const curate=(()=>{let shown=0,screen=null;return {
  mount(target){const own=++shown;loadPart(()=>import('../ui/screens/civitai-curate/index.ts')).then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,{...civitaiContext,toast,navigate,openPrompt:promptToImage,openModel:showModel,openSearch:q=>handToSearch(q)});}).catch(error=>{if(own===shown&&!error.outdated)toast(error.message,{kind:'error'});});},
  unmount(){shown++;screen?.unmount();}};})();
// The old Civitai Studio is told when the shared ratings (ui/data/civitai-settings.ts) change; watched from the first Civitai page on.
let ratingsWatch=null,ratingsSeen='';
function watchRatings(){
  if(!ratingsWatch)ratingsWatch=contentRatings.subscribe(({data})=>{const seen=JSON.stringify(data);if(!data||seen===ratingsSeen)return;ratingsSeen=seen;studio.setContentRatings(data);});
  contentRatings.refresh();
}
const routeTransition=createRouteTransition();
// A plain move to another page is one continuous change; opening an item or redrawing the same page is immediate.
function applyAssetRoute(route,options={}){
  // Between settings leaves the screen stays (the globe keeps turning): no page change to move through.
  const inSettings=/^settings\//.test(mountedRoute||'')&&route.base.startsWith('settings/');
  routeTransition.run(route.target||options.force||inSettings?'':routeMotionKind(mountedRoute,route.base),()=>applyAssetRouteNow(route,options));
}
function applyAssetRouteNow(route,options={}){
  const same=mountedRoute===route.base;
  const utilityQueryChanged=(route.base.startsWith('composer/')||route.base.startsWith('director/')||['activity/all','tasks/all','edit/video','edit/image'].includes(route.base))&&mountedUtilityQuery!==new URLSearchParams(location.hash.split('?')[1]||'').toString();
  const homeEntry=homeNavigationHash===location.hash;if(homeEntry)homeNavigationHash='';
  const imagesWant=route.base==='assets/images'?'table':'';
  // Between Director › Film and › Canvas the page stays: the same canvas turns to its other view, and the menu follows.
  const views=/^director\/(?:film|canvas)$/;
  if(!same&&!options.force&&!utilityQueryChanged&&!homeEntry&&views.test(mountedRoute||'')&&views.test(route.base)&&directorCanvasViews?.view?.(route.base.split('/')[1])){switchLeafInPlace(route.base);return;}
  // Between settings leaves and queries the settings screen stays: it only shows another leaf (ui/screens/settings).
  const settingsParams=new URLSearchParams(location.hash.split('?')[1]||'');
  if(!options.force&&!homeEntry&&/^settings\//.test(mountedRoute||'')&&route.base.startsWith('settings/')&&(!same||mountedUtilityQuery!==settingsParams.toString())&&utilities.showSettings(route.base.split('/')[1],settingsParams)){mountedUtilityQuery=settingsParams.toString();switchLeafInPlace(route.base);return;}
  if(!same||options.force||utilityQueryChanged||homeEntry||(imagesWant&&imagesSurface!==imagesWant))renderRoute({restoreCurrent:options.restoreCurrent===true&&!homeEntry});
  if(route.base==='assets/images'){if(route.target){if(tableDoor.open)tableDoor.open(route.target.id);else tableDoor.want=route.target.id;}else{tableDoor.want='';tableDoor.close?.();}}
  if(route.base==='assets/models'){if(route.target){if(dialDoor.open)dialDoor.open(route.target.id);else dialDoor.want=route.target.id;}else{dialDoor.want='';dialDoor.close?.();}return;}
  if(route.base==='assets/videos'){if(route.target){if(reelDoor.open)reelDoor.open(route.target.id);else reelDoor.want=route.target.id;}else{reelDoor.want='';reelDoor.close?.();}return;}
  if(route.base==='assets/music'){if(route.target){if(discDoor.open)discDoor.open(route.target.id);else discDoor.want=route.target.id;}else{discDoor.want='';discDoor.close?.();}}
}
function navLink(c) {
  const name=escapeHtml(categoryName(c));
  const leaves=visibleLeaves(c),last=(c.id==='settings'&&appUpdates.get().data?.available?leaves.find(leaf=>leaf[0]==='updates'):null)||(c.id==='director'||c.id==='settings'?null:leaves.find(leaf=>leaf[0]===state.lastLeaves[c.id]))||leaves[0];
  const active=c.id===state.category,children=active&&c.id!=='settings'&&c.leaves.length>1?'<div class="nav-subnavigation"'+(c.id==='settings'?' data-settings-navigation':'')+'>'+sectionNavigation(c)+'</div>':'';
  // The collapsed rail shows only icons; its flyout lists a section's pages.
  const flyout=c.id!=='settings'&&leaves.length>1?'<template class="nav-flyout-source">'+visibleLeaves(c).filter(leaf=>c.id!=='assets'||leaf[0]!=='components').map(leaf=>'<a href="#'+c.id+'/'+leaf[0]+'"'+(active&&leaf[0]===(c.id==='assets'&&state.leaf==='components'?'models':state.leaf)?' aria-current="page"':'')+'>'+escapeHtml(leafName(leaf))+'</a>').join('')+'</template>':'';
  return '<div class="nav-group" data-nav-group="'+c.id+'"><a class="nav-item" href="#'+c.id+'/'+last[0]+'" data-category="'+c.id+'" aria-label="'+name+'">'+(c.id==='home'?icon('grid-2x2'):renderNavigationIcon(c.id))+'<span class="nav-name">'+name+'</span></a>'+children+flyout+'</div>';
}
function sectionNavigation(category) {
  const activeLeaf=category.id==='assets'&&state.leaf==='components'?'models':state.leaf;
  return visibleLeaves(category).filter(leaf=>category.id!=='assets'||leaf[0]!=='components').map(leaf=>'<a href="#'+category.id+'/'+leaf[0]+'" '+(leaf[0]===activeLeaf?'aria-current="page"':'')+'>'+escapeHtml(leafName(leaf))+'</a>').join('');
}
function componentsPreferenceChanged(next,previous) {
  if(!next.loaded||next.visible===previous.visible)return;
  syncNav();
  if(state.category==='assets')$('#section-navigation').innerHTML=sectionNavigation(categories[0]);
  const tabs=$('[data-model-library-tabs]');if(tabs)tabs.outerHTML=renderModelLibraryTabs({active:state.leaf,componentsVisible:false});

}
function measureModelLibraryHeader() {
  const tabs=$('#model-library-header-tabs');
  if(!tabs||tabs.hidden)return;
  const width=$('#breadcrumb').offsetWidth+tabs.offsetWidth+16;
  document.documentElement.style.setProperty('--model-library-header-width',Math.ceil(width)+'px');
}
if(typeof ResizeObserver==='function'){
  const modelLibraryHeaderObserver=new ResizeObserver(measureModelLibraryHeader);
  modelLibraryHeaderObserver.observe($('#breadcrumb'));
  modelLibraryHeaderObserver.observe($('#model-library-header-tabs'));
}
const sidebar = createSidebar();
const resourceMonitor = createResourceMonitor({element:$('#resource-monitor')});
const comfyOffNotice = createComfyOffNotice({navigate,refreshStatus:()=>comfyStatus.refresh()});
const comfyStatus = createComfyStatus({element:$('#comfy-status'),fast:()=>document.documentElement.dataset.comfyOffNotice==='true',onChange:value=>comfyOffNotice.update(value)});
// Workspaces read as three small groups: what is kept, what is made, and
// what the app connects to.
const navGroupStarts={assets:'navGroupKeep',composer:'navGroupMake',civitai:'navGroupConnect'};
const navGroupCaption=c=>navGroupStarts[c.id]?'<div class="nav-group-caption" role="presentation"><span>'+escapeHtml(t('shell.'+navGroupStarts[c.id]))+'</span></div>':'';
function syncNav() {
  const { workspaces, utilities: utilityCategories } = navigationGroups();
  $('#navigation').innerHTML = workspaces.map(c=>navGroupCaption(c)+navLink(c)).join('');
  const recordsActive=['tasks','activity'].includes(state.category);
  $('#utility-navigation').innerHTML='<div class="nav-group"><a class="nav-item" href="#activity/all" data-category="records" aria-label="'+escapeHtml(t('shell.navRecords'))+'"'+(recordsActive?' aria-current="page"':'')+'>'+icon('history')+'<span class="nav-name">'+escapeHtml(t('shell.navRecords'))+'</span></a>'+'</div>'+utilityCategories.filter(c=>c.id==='settings').map(navLink).join('');
  document.querySelectorAll('[data-category]').forEach(a => {if(a.dataset.category === state.category)a.setAttribute('aria-current','page');});
  const modal = state.navOpen && sidebarMobileViewport();
  $('#sidebar').classList.toggle('is-open',modal); $('#shell-main').inert = modal;
  $('#overlay-backdrop').hidden = !modal; document.body.classList.toggle('has-modal',modal);
  $('.mobile-menu').setAttribute('aria-expanded',String(modal));
  sidebar.refresh();
  appUpdateIndicator.refresh();
}
// Director › Film ↔ Canvas and the settings leaves keep their screen: only the menu, the titles and the page name follow.
function switchLeafInPlace(base){
  const [id,leafId]=base.split('/'),category=categories.find(c=>c.id===id),leaf=category.leaves.find(l=>l[0]===leafId)||category.leaves[0];
  state.leaf=leaf[0];state.lastLeaves[id]=leaf[0];mountedRoute=id+'/'+leaf[0];document.body.dataset.workspaceLeaf=leaf[0];syncNav();
  let {pageTitle,headerTitle,documentTitle}=navigationTitles(category,leaf);
  if(id==='settings'){headerTitle=leafName(leaf);document.documentElement.dataset.studioPage='settings-'+leaf[0];}
  document.documentElement.style.setProperty('--awiw-page-name',JSON.stringify(String(headerTitle||'')));
  $('#breadcrumb').innerHTML='<strong>'+escapeHtml(headerTitle)+'</strong>';$('#page-heading').innerHTML='<h1>'+escapeHtml(pageTitle)+'</h1>';
  document.documentElement.style.setProperty('--studio-title-space', Math.min(260, Math.ceil($('#breadcrumb strong').offsetWidth) + 52) + 'px');
  $('#section-navigation').innerHTML=sectionNavigation(category);if(documentTitle)document.title=documentTitle;
}
function renderRoute({restoreCurrent=false}={}) {
  const canonicalHash = '#' + canonicalWorkspaceRoute(location.hash);
  if (location.hash && location.hash !== canonicalHash) history.replaceState(history.state, '', canonicalHash);
  startupDiagnostics.beginRoute(canonicalHash);
  homeWorkspace.unmount();
  memorySpace.unmount();synaviqueWorkspace.unmount();characterStudio.unmount();directorCanvas.unmount();directorStories.unmount();libraryCanvas.unmount();libraryTable.unmount();libraryDial.unmount();characterAssets.unmount();
  libraryReel.unmount();libraryDisc.unmount();imageComposer.unmount();videoComposer.unmount();videoEditor.unmount();musicComposer.unmount();voiceComposer.unmount();motionComposer.unmount();civitaiSearch.unmount();studio.unmount();updates.unmount();curate.unmount();newComfy.unmount();utilities.unmount();
  translateDocument();
  let [categoryId,leafId] = readAssetRoute(location.hash).base.split('/');
  const category = categories.find(c=>c.id === categoryId) || categories[0];
  // An unknown settings leaf opens the whole globe (the first leaf); elsewhere the last leaf of the category.
  const leaf = category.leaves.find(l=>l[0]===leafId) || (['director','settings'].includes(category.id)?null:category.leaves.find(l=>l[0]===state.lastLeaves[category.id])) || category.leaves[0];
  const changed = state.category !== category.id || state.leaf !== leaf[0];
  state.category=category.id; state.leaf=leaf[0]; state.lastLeaves[category.id]=leaf[0]; state.navOpen=false;
  mountedRoute=category.id+'/'+leaf[0];
  const utilityParams=new URLSearchParams(location.hash.split('?')[1]||'');
  if(['composer','edit','director'].includes(category.id)){
    const workRoute=mountedRoute;
    restoreCurrent=restoreCurrent||visitedWorkRoutes.has(workRoute);
    visitedWorkRoutes.add(workRoute);
  }
  document.documentElement.dataset.studioPage = ({'synavique/chat':'synavique-chat','composer/image':'image','edit/image':'image','edit/video':'video-edit','composer/video':'video','director/film':'director-canvas','director/canvas':'director-canvas','director/stories':'director-stories','composer/character-studio':'character-studio','composer/music':'music','composer/voice':'voice','composer/motion':'motion','assets/models':'models','assets/components':'components','assets/images':'gallery','assets/videos':'video-library','assets/music':'music-library','assets/characters':'character-references','civitai/curate':'civitai-curate','civitai/studio':'civitai-studio','tasks/all':'tasks','activity/all':'activity','settings/general':'settings-general','settings/ai-connections':'settings-ai-connections','settings/civitai':'settings-civitai','settings/youtube':'settings-youtube','settings/downloads':'settings-downloads','settings/updates':'settings-updates'})[mountedRoute] || '';
  mountedUtilityQuery=utilityParams.toString();
  syncNav();
  const activityPage=['tasks','activity'].includes(category.id);
  let {pageTitle,headerTitle,documentTitle}=navigationTitles(category,leaf);
  if(['activity','tasks'].includes(category.id)){
    const recordTitle=recordTabs(category.id==='tasks'?'tasks':'history',{scope:utilityParams.get('scope')},getLocale()).find(tab=>tab.active)?.label;
    if(recordTitle){const records=t('shell.navRecords');pageTitle=records;headerTitle=records;documentTitle=records+' · AWIW';}
  }
  if(category.id==='settings')headerTitle=leafName(leaf);
  document.body.classList.toggle('activity-page',activityPage);
  document.body.classList.toggle('settings-page',category.id==='settings');
  document.body.classList.toggle('composer-page',['composer','director','edit'].includes(category.id));
  document.body.classList.toggle('director-page',category.id==='director');
  document.body.dataset.workspace=category.id;
  // Create and Edit › Image run to the top edge: no shared top bar, the work floats over the page.
  document.body.dataset.barless=String(category.id==='composer'||(category.id==='director'&&leaf[0]==='stories')||(category.id==='edit'&&['image','video'].includes(leaf[0])));
  document.body.dataset.workspaceLeaf=leaf[0];
  const modelLibraryRoute=category.id==='assets'&&['models','components'].includes(leaf[0]);
  // The collapsed rail hides page names; Create's work pill names the page.
  document.documentElement.style.setProperty('--awiw-page-name',JSON.stringify(String(modelLibraryRoute?t('shell.navModels'):headerTitle||'')));
  $('#breadcrumb').innerHTML = '<strong>'+escapeHtml(modelLibraryRoute?t('shell.navModels'):headerTitle)+'</strong>';
  const modelLibraryHeader=$('#model-library-header-tabs');
  modelLibraryHeader.hidden=!modelLibraryRoute;
  modelLibraryHeader.innerHTML=modelLibraryRoute?renderModelLibraryTabs({active:leaf[0],componentsVisible:false}):'';
  measureModelLibraryHeader();
  document.documentElement.style.setProperty('--studio-title-space', Math.min(260, Math.ceil($('#breadcrumb strong').offsetWidth) + 52) + 'px');
  $('#section-navigation').innerHTML = sectionNavigation(category);
  $('#section-navigation').hidden=activityPage;
  if(category.id==='civitai'){watchRatings();promptRatingsOnce(leaf[0]!=='studio');}else{promptRatingsOnce(false);closeRatings();}
  $('#section-navigation a[aria-current="page"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  const liveModels=category.id==='assets'&&leaf[0]==='models';
  document.body.classList.toggle('asset-library-page',category.id==='assets');
  $('#page-heading').innerHTML = '<h1>'+escapeHtml(pageTitle)+'</h1>';
  const host=$('#workspace-content');
  if(category.id==='home'){host.innerHTML='<div id="home-content"></div>';homeWorkspace.mount($('#home-content'));}
  else if(liveModels) {document.body.dataset.barless='true';host.innerHTML='<div id="library-dial-content"></div>';libraryDial.mount($('#library-dial-content'));}
  // The component files screen is folded into the dial's auxiliary list; its old address opens that list.
  else if(category.id==='assets'&&leaf[0]==='components') {dialDoor.aux=true;location.replace('#assets/models');return;}
  else if(category.id==='assets'&&leaf[0]==='film') {document.body.dataset.barless='true';host.innerHTML='<div id="library-canvas-content"></div>';libraryCanvas.mount($('#library-canvas-content'));}
  else if(category.id==='assets'&&leaf[0]==='characters') {document.body.dataset.barless='true';host.innerHTML='<div id="library-lineup-content"></div>';characterAssets.mount($('#library-lineup-content'));}
  else if(category.id==='assets'&&leaf[0]==='images') {imagesSurface='table';document.body.dataset.barless='true';host.innerHTML='<div id="library-table-content"></div>';libraryTable.mount($('#library-table-content'));}
  else if(category.id==='assets'&&leaf[0]==='videos') {document.body.dataset.barless='true';host.innerHTML='<div id="library-reel-content"></div>';libraryReel.mount($('#library-reel-content'));}
  else if(category.id==='assets'&&leaf[0]==='music') {document.body.dataset.barless='true';host.innerHTML='<div id="library-disc-content"></div>';libraryDisc.mount($('#library-disc-content'));}
  else if(category.id==='composer'&&leaf[0]==='image') {host.innerHTML='<div id="image-composer-content"></div>';imageComposer.mount($('#image-composer-content'),{restoreCurrent,workspace:'create'});}
  else if(category.id==='edit'&&leaf[0]==='image') {host.innerHTML='<div id="image-composer-content"></div>';imageComposer.mount($('#image-composer-content'),{restoreCurrent,workspace:'edit'});}
  else if(category.id==='edit'&&leaf[0]==='video') {host.innerHTML='<div id="video-editor-content"></div>';videoEditor.mount($('#video-editor-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='video') {host.innerHTML='<div id="video-composer-content"></div>';videoComposer.mount($('#video-composer-content'),{restoreCurrent});}
  else if(category.id==='director'&&leaf[0]==='stories') {host.innerHTML='<div id="director-stories-content"></div>';directorStories.mount($('#director-stories-content'));}
  else if(category.id==='director'&&['film','canvas'].includes(leaf[0])) {document.body.dataset.barless='true';host.innerHTML='<div id="director-canvas-content" data-view="'+leaf[0]+'"></div>';directorCanvas.mount($('#director-canvas-content'));}
  else if(category.id==='composer'&&leaf[0]==='music') {host.innerHTML='<div id="music-composer-content"></div>';musicComposer.mount($('#music-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='motion') {host.innerHTML='<div id="motion-composer-content" class="motion-composer-host"></div>';motionComposer.mount($('#motion-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='voice') {host.innerHTML='<div id="voice-composer-content"></div>';voiceComposer.mount($('#voice-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='character-studio') {host.innerHTML='<div id="character-studio-content"></div>';characterStudio.mount($('#character-studio-content'),{restoreCurrent});}
  else if(category.id==='composer') {host.innerHTML='';location.replace('#composer/image');}
  else if(category.id==='reminique') {document.body.dataset.barless='true';host.innerHTML='<div id="reminique-content"></div>';memorySpace.mount($('#reminique-content'));}
  else if(category.id==='synavique') {host.innerHTML='<div id="synavique-content"></div>';synaviqueWorkspace.mount($('#synavique-content'));}
  else if(category.id==='comfy') {document.body.dataset.barless='true';host.innerHTML='<div id="comfy-content"></div>';newComfy.mount($('#comfy-content'),newComfyLeaves.has(leaf[0])?leaf[0]:'launcher',utilityParams);}
  else if(category.id==='civitai'&&leaf[0]==='studio') {document.body.dataset.barless='true';host.innerHTML='<div id="studio-content"></div>';studio.mount($('#studio-content'));}
  else if(category.id==='civitai'&&leaf[0]==='updates') {document.body.dataset.barless='true';host.innerHTML='<div id="updates-content"></div>';updates.mount($('#updates-content'));}
  else if(category.id==='civitai'&&leaf[0]==='curate') {document.body.dataset.barless='true';host.innerHTML='<div id="curate-content"></div>';curate.mount($('#curate-content'));}
  else if(category.id==='civitai') {document.body.dataset.barless='true';host.innerHTML='<div id="civitai-content"></div>';civitaiSearch.mount($('#civitai-content'));}
  else {document.body.dataset.barless='true';host.innerHTML='<div id="utilities-content"'+(activityPage?' class="records-day-host"':'')+'></div>';utilities.mount($('#utilities-content'),category.id,leaf[0],utilityParams);}
  document.title=documentTitle;
  if(changed) window.scrollTo(0,0);
  if(category.id==='home'||(category.id==='assets'&&['models','components','images','videos','music'].includes(leaf[0])))startupDiagnostics.workspaceReady();
}
$('.mobile-menu').innerHTML=icon('menu');
document.addEventListener('click',e=>{
  if(e.target.closest('[data-asset-back]')){e.preventDefault();assetNavigation.back();return;}
  const skip=e.target.closest('.skip-link'); if(skip){e.preventDefault();$('#main').focus();return;}
  const nav=e.target.closest('.nav-item,.brand');
  const creationLink=e.target.closest('.nav-item[data-category],.nav-subnavigation a,#section-navigation a');
  if(creationLink&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
    const hash=creationLink.getAttribute('href')||'';
    if(/^#(?:director|edit)\//.test(hash)){homeNavigationHash=hash;if(location.hash===hash){e.preventDefault();assetNavigation.sync({force:true});}}
  }
  if(nav&&state.navOpen){state.navOpen=false;syncNav();$('#main').focus();}
  const action=e.target.closest('[data-action]')?.dataset.action;
  if(action==='toggle-nav'){state.navOpen=!state.navOpen;syncNav();if(state.navOpen)$('#navigation .nav-item').focus();}
  if(action==='close-preview')$('#preview-dialog').close();
});
window.addEventListener('awiw:languagechange',()=>{ notifications.clear();shellSearch.refresh();globalTaskStatus.refresh();assetNavigation.sync({force:true,restoreCurrent:true}); });
window.addEventListener('pagehide',()=>{notifications.clear();startupDiagnostics.dispose();});
$('#overlay-backdrop').onclick=()=>{state.navOpen=false;syncNav();$('.mobile-menu').focus();};
document.addEventListener('keydown',e=>{
  if($('dialog[open]'))return;
  if(e.key==='Escape'&&state.navOpen){state.navOpen=false;syncNav();$('.mobile-menu').focus();}
  if(e.key==='Tab'&&state.navOpen){
    const nodes=[...$('#sidebar').querySelectorAll('a,button,select')].filter(n=>n.getClientRects().length);
    if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus();}
    else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus();}
  }
});
document.querySelectorAll('body > dialog').forEach(dialog=>dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
}));
function syncViewportNavigation(){if(!sidebarMobileViewport())state.navOpen=false;syncNav();}
window.addEventListener('resize',syncViewportNavigation);
window.addEventListener('awiw:uiscalechange',syncViewportNavigation);
window.addEventListener('hashchange',()=>assetNavigation.sync());
window.addEventListener('popstate',()=>assetNavigation.sync());
const globalTaskStatus=createGlobalTaskStatus({element:$('#global-task-status'),navigate});
window.addEventListener('pagehide',event=>{if(!event.persisted){shellPresentation.abort();shellSearch.dispose();homeWorkspace.unmount();memorySpace.unmount();globalTaskStatus.dispose();componentPreferences.dispose();resourceMonitor.dispose();comfyStatus.dispose();comfyOffNotice.dispose();mcpOperationApprovals.dispose();stopUpdateWatch();stopLanguageWatch();appUpdateIndicator.dispose();}});
window.addEventListener('focus',()=>void componentPreferences.refresh());
if(!location.hash)history.replaceState(history.state,'','#home/overview');
assetNavigation.sync({force:true});
startupDiagnostics.shellReady();
void componentPreferences.refresh();
// One update value for the side menu mark and the settings page (ui/data/app-updates.ts, every 6 hours here).
const stopUpdateWatch=appUpdates.subscribe(({data})=>{
  appUpdateIndicator.refresh(data);
  if(data?.available)$('#utility-navigation [data-category="settings"]')?.setAttribute('href','#settings/updates');
});
// The screen language is kept by this AWIW (an AI can change it): followed here whenever it is read again.
const stopLanguageWatch=followServerLanguage();
mountCompanion({getLocale,isMotionReduced});
