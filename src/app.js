import { bindLocalAiSetup, openLocalAi } from '../ui/data/local-ai-setup.ts';
import { recordTabs } from './records-presentation.js';
import { createComponentPreferences, assetLeavesWithComponents } from './component-preferences.js';
import { createComposerWorkStore } from './composer-work-store.js';
import { bindReminiqueComposer } from './reminique-pair-draft.js';
import { createLibraryScreen, createWorkScreen } from './screen-workspace.js';
import { createLazyWorkspace, createWorkspacePreparation, loadPart, loadWorkspaceStyles } from './lazy-workspace.js';
import { createStartupDiagnostics } from './startup-diagnostics.js';
import { createUtilityWorkspaces } from './utility-workspaces.js';
import { closeRatings, promptRatingsOnce } from '../ui/parts/civitai/ratings.ts';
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
import { createRouteTransition, routeMotionKind } from './route-transition.js';
import { createNotifications } from './notifications.js';
import { mountShellPresentation } from './shell-presentation.js';
import { mountMcpOperationApprovals } from './mcp-operation-approvals.js';
import { mountCivitaiVisitLinks } from '../shared/civitai-visit-links.js';
import { renderIcon as icon, renderNavigationIcon } from './icons.js';
import { pageZoom } from './ui-geometry.js';
import { escapeHtml } from '../shared/html-escape.js';

initializeMotionPreference();
const startupDiagnostics=createStartupDiagnostics({readRoute:()=> '#'+canonicalWorkspaceRoute(location.hash)});
const shellPresentation = new AbortController();
mountShellPresentation(document, shellPresentation.signal);

mountCivitaiVisitLinks({ signal: shellPresentation.signal });
const mcpOperationApprovals = mountMcpOperationApprovals();

const $ = (selector) => document.querySelector(selector);
const notifications = createNotifications({host:$('#toast'),getBottomOffset:()=>{
  // A Create page's composer floats above the window's bottom edge: stand clear of the whole composer.
  const dock = $('#screen-content')?.firstElementChild?.shadowRoot?.querySelector('.dock');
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
const prepareWorkspace = createWorkspacePreparation();
// Create and Edit (ui/screens/create-*, edit-*). What each gets from src/ is in screen-context.js; the shell adds where things go.
const workShell={toast,navigate,workStore:composerWorkStore,showImage,
  chooseAsset:request=>chooseAsset(request),chooseFolder:request=>appFolders.choose(request),openWorkflow:data=>comfy.openWorkflow(data),
  openImage:data=>imageEditor.openImage(data),openVideo:data=>videoComposer.openImage(data),sendVideo:data=>videoComposer.receiveVideo(data),
  receiveEditedAsset:data=>characterStudio.receiveEditedAsset(data)};
const workScreen=(route,load,contextFor,service)=>createWorkScreen({...lazyWorkspaceOptions,route,load,contextFor,navigate,...(service?{prepare:()=>prepareWorkspace(service)}:{})});
const imageComposer=workScreen('composer/image',()=>import('../ui/screens/create-image/index.ts'),contexts=>contexts.pictureContext(workShell),'composer-works');
const imageEditor=workScreen('edit/image',()=>import('../ui/screens/edit-image/index.ts'),contexts=>contexts.pictureEditContext(workShell),'composer-works');
const videoComposer=workScreen('composer/video',()=>import('../ui/screens/create-video/index.ts'),contexts=>contexts.workContext(workShell,'video'));
const videoEditor=workScreen('edit/video',()=>import('../ui/screens/edit-video/index.ts'),contexts=>contexts.workContext(workShell,'edit'));
const musicComposer=workScreen('composer/music',()=>import('../ui/screens/create-music/index.ts'),contexts=>contexts.workContext(workShell,'music'),'composer-works');
const voiceComposer=workScreen('composer/voice',()=>import('../ui/screens/create-voice/index.ts'),contexts=>contexts.workContext(workShell,'voice'),'voice');
const motionComposer=workScreen('composer/motion',()=>import('../ui/screens/create-motion/index.ts'),contexts=>contexts.workContext(workShell,'motion'));
const characterStudio=workScreen('composer/character-studio',()=>import('../ui/screens/create-character/index.ts'),contexts=>contexts.characterContext(workShell));
bindReminiqueComposer(value=>imageComposer.invoke('openRecommendedPair',value));
const workScreens={'composer/image':imageComposer,'edit/image':imageEditor,'composer/video':videoComposer,'edit/video':videoEditor,
  'composer/music':musicComposer,'composer/voice':voiceComposer,'composer/motion':motionComposer,'composer/character-studio':characterStudio};
// Library (ui/screens/library-*). A door holds the item asked for from another screen until its screen is there.
const door=()=>({want:'',open:null,close:null});
const imagesDoor={...door(),closed:()=>{if(readAssetRoute(location.hash).target)assetNavigation.changed(null,{replace:true});}};
const modelsDoor={...door(),aux:false};
const doors={'assets/images':imagesDoor,'assets/models':modelsDoor,'assets/videos':door(),'assets/music':door()};
const libraryShell={toast,navigate,chooseFolder:request=>appFolders.choose(request),onDetailChange:assetNavigation.changed,
  openCreate:()=>navigate('composer','image'),openSearch:q=>handToSearch(q),openPrompt:promptToImage,openModel:id=>showModel(id,{fromDetail:true}),
  openMotion:data=>motionComposer.openAsset(data),openStudio:data=>studio.open(data),
  openWorkflow:data=>comfy.openWorkflow(data),openMetadataWorkflow:data=>comfy.openMetadataWorkflow(data),openLora:data=>comfy.openLora(data)};
const libraryScreen=(load,handoffs={})=>createLibraryScreen({...lazyWorkspaceOptions,styles:['/src/reminique.css'],load,contextFor:contexts=>contexts.libraryContext({...libraryShell,...handoffs})});
const libraryScreens={
  'assets/images':libraryScreen(()=>import('../ui/screens/library-images/index.ts'),{door:imagesDoor,openImage:data=>imageEditor.openImage(data),openVideo:data=>videoComposer.openImage(data),openPromptReference:data=>imageComposer.openPhoto(data),openImageSettings:data=>imageComposer.openSettings(data)}),
  'assets/models':libraryScreen(()=>import('../ui/screens/library-models/index.ts'),{door:modelsDoor,openImage:id=>showImage(id,{fromDetail:true})}),
  'assets/videos':libraryScreen(()=>import('../ui/screens/library-videos/index.ts'),{door:doors['assets/videos'],openEdit:data=>videoEditor.openAsset(data),sendVideo:data=>videoComposer.receiveVideo(data),openSettings:data=>videoComposer.openSettings(data)}),
  'assets/music':libraryScreen(()=>import('../ui/screens/library-music/index.ts'),{door:doors['assets/music'],openMusic:data=>musicComposer.openAsset(data),openVoice:data=>voiceComposer.openAsset(data)}),
  'assets/characters':libraryScreen(()=>import('../ui/screens/library-characters/index.ts')),
  'assets/film':libraryScreen(()=>import('../ui/screens/library-film/index.ts'))};
const memorySpace = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./reminique-space.js'),create:module=>module.createMemorySpace({escapeHtml}),
  styles:['/src/reminique.css','/src/reminique-space.css']});
// Synavique (ui/screens/synavique) keeps its page while the person moves between its talks: it reads the address itself.
let synaviqueView=null;
const synaviqueRoute=()=>{if(readAssetRoute(location.hash).base==='synavique/chat')synaviqueView?.route();};
const synaviqueWorkspace = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('synavique'),
  load:()=>Promise.all([import('../ui/screens/synavique/index.ts'),import('./screen-context.js')]),
  create:([module,contexts])=>(synaviqueView=module.createSynaviqueWorkspace(contexts.talkContext({toast})))});
// Director is its canvas; Stories sits beside it until it moves inside.
const directorStories=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-stories.js'),create:module=>module.createDirectorStories({escapeHtml,toast,navigate}),styles:['/src/director-stories.css']});
// Film and Canvas are two views of one workspace (the same canvas, as a film or as its cards): kept here to switch between them in place.
let directorCanvasViews=null;
const directorCanvas=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-canvas.js'),create:module=>(directorCanvasViews=module.createDirectorCanvas({icon,escapeHtml,toast,navigate})),styles:['/src/director-canvas.css']});
// What the shell hands every new Civitai screen: the page mark and the start-up report.
const civitaiContext={pageClass:(name,on)=>document.body.classList.toggle(name,on),ready:()=>startupDiagnostics.workspaceReady()};
// Civitai › Search (ui/screens/civitai-search): loaded on first use; leaving while it loads mounts nothing. Other screens hand it words.
const civitaiSearch=(()=>{let shown=0,screen=null;return {
  mount(target){const own=++shown;loadPart(()=>import('../ui/screens/civitai-search/index.ts')).then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,{...civitaiContext,toast,navigate,openPrompt:promptToImage,openModel:showModel,chooseFolder:request=>appFolders.choose(request)});}).catch(error=>{if(own===shown&&!error.outdated)toast(error.message,{kind:'error'});});},
  unmount(){shown++;screen?.unmount();}};})();
const handToSearch=q=>loadPart(()=>import('../ui/screens/civitai-search/index.ts')).then(module=>{module.openSearch(q);navigate('civitai','search');}).catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});});
// Civitai › Studio (ui/screens/civitai-studio): loaded on first use; leaving while it loads mounts nothing. It opens a library
// picture and the app's asset chooser, and takes the pictures the library hands over (open: Library › Images "To Studio").
const studio=(()=>{let shown=0,screen=null;const load=()=>loadPart(()=>import('../ui/screens/civitai-studio/index.ts')),failed=error=>{if(!error.outdated)toast(error.message,{kind:'error'});};return {
  mount(target){const own=++shown;load().then(module=>{if(own!==shown||!target.isConnected)return;screen=module;module.mount(target,{...civitaiContext,toast,openGallery:id=>id?showImage(id,{mediaType:'image'}):navigate('assets/images'),chooseAsset:request=>chooseAsset(request)});}).catch(error=>{if(own===shown)failed(error);});},
  unmount(){shown++;screen?.unmount();},
  open(data){load().then(module=>{module.openStudio(data);navigate('civitai','studio');}).catch(failed);}};})();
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
let assetChosen=null,assetWords=null,assetUse=null;
bindLocalAiSetup(async signal=>{
  const [module]=await Promise.all([loadPart(()=>import('./composer-ai-setup.js')),loadWorkspaceStyles(document,['/src/prompt-ai.css'])]);
  if(signal?.aborted)return;
  await new Promise(resolve=>{
    const done=()=>{signal?.removeEventListener('abort',leave);resolve();};
    const setup=module.createComposerAiSetup({toast,onClose:done});
    const leave=()=>setup.close({restoreFocus:false});
    if(!setup.open()){done();return;}
    signal?.addEventListener('abort',leave,{once:true});
  });
});
const assetPickers=new Map();
// The window belongs to the screen that asked: it goes when the page does.
const closeAssetPickers=()=>{for(const picker of assetPickers.values())picker.closeAssets({restoreFocus:false});};
async function chooseAsset({mediaType='video',workflowFilter='',words,use=null}){
  const kind=`${mediaType}:${workflowFilter}`,page=mountedRoute;
  if(!assetPickers.has(kind)){
    const {talkContext}=await loadPart(()=>import('./screen-context.js')),{createPicker,iconPath}=talkContext({});
    if(!assetPickers.has(kind)){
      const host=document.createElement('div');host.hidden=true;document.body.append(host);
      const settle=value=>{const resolve=assetChosen;assetChosen=null;resolve?.(value);return Boolean(resolve);};
      const picker=createPicker({iconPath,assetsOnly:true,assetMediaType:mediaType,...(workflowFilter?{workflowFilter}:{}),dialogContainer:()=>document.body,
        getMessage:(key,values)=>assetWords?.(key,values),onChoose:(value,current)=>assetUse?assetUse(value,current):settle(value),onAssetsClose:()=>settle(null),onError:message=>{if(message)toast(message,{kind:'error'});}});
      picker.mount(host);assetPickers.set(kind,picker);
    }
  }
  if(mountedRoute!==page)return null;
  assetWords=words;assetUse=use;assetChosen?.(null);
  return new Promise(resolve=>{assetChosen=resolve;assetPickers.get(kind).openAssets();});
}
// What the settings screen (ui/screens/settings/index.ts SettingsContext) gets from this shell. The size, motion and
// panel widths stay in this browser (their old owners here).
const settingsContext={toast,navigate,chooseAsset,origin:()=>location.origin,goTo:address=>location.assign(address),
  chooseFolder:request=>appFolders.choose(request),
  openLocalAi:()=>void openLocalAi().catch(error=>{if(!error.outdated)toast(error.message,{kind:'error'});}),
  screen:{scale:()=>window.awiwUiScale.snapshot(),setScale:value=>window.awiwUiScale.set(value),reducedMotion:()=>isMotionReduced(),setReducedMotion:reduced=>setMotionReduced(reduced),resetPanels:()=>resetPanelSizes()}};
const utilities = createUtilityWorkspaces({...lazyWorkspaceOptions,settingsContext,
  workSource:{subscribe:listener=>globalTaskStatus.subscribe(listener),reload:()=>globalTaskStatus.reload()},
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
  // Between Director › Film and › Canvas the page stays: the same canvas turns to its other view, and the menu follows.
  const views=/^director\/(?:film|canvas)$/;
  if(!same&&!options.force&&!utilityQueryChanged&&!homeEntry&&views.test(mountedRoute||'')&&views.test(route.base)&&directorCanvasViews?.view?.(route.base.split('/')[1])){switchLeafInPlace(route.base);return;}
  // Between settings leaves and queries the settings screen stays: it only shows another leaf (ui/screens/settings).
  const settingsParams=new URLSearchParams(location.hash.split('?')[1]||'');
  if(!options.force&&!homeEntry&&/^settings\//.test(mountedRoute||'')&&route.base.startsWith('settings/')&&(!same||mountedUtilityQuery!==settingsParams.toString())&&utilities.showSettings(route.base.split('/')[1],settingsParams)){mountedUtilityQuery=settingsParams.toString();switchLeafInPlace(route.base);return;}
  if(!same||options.force||utilityQueryChanged||homeEntry)renderRoute({restoreCurrent:options.restoreCurrent===true&&!homeEntry});
  const asked=doors[route.base];
  if(!asked)return;
  if(!route.target){asked.want='';asked.close?.();}
  else if(asked.open)asked.open(route.target.id);
  else asked.want=route.target.id;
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
  closeAssetPickers();
  for(const screen of [...Object.values(workScreens),...Object.values(libraryScreens),memorySpace,synaviqueWorkspace,directorCanvas,directorStories,civitaiSearch,studio,updates,curate,newComfy,utilities])screen.unmount();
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
  document.body.classList.toggle('synavique-page',category.id==='synavique');
  document.body.classList.toggle('settings-page',category.id==='settings');
  document.body.classList.toggle('composer-page',['composer','director','edit'].includes(category.id));
  document.body.classList.toggle('director-page',category.id==='director');
  document.body.dataset.workspace=category.id;
  // Create and Edit › Image run to the top edge: no shared top bar, the work floats over the page.
  document.body.dataset.barless=String(category.id==='composer'||(category.id==='director'&&leaf[0]==='stories')||(category.id==='edit'&&['image','video'].includes(leaf[0]))||category.id==='synavique'||(category.id==='assets'&&leaf[0]!=='components'));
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
  if(category.id==='civitai'){contentRatings.refresh();promptRatingsOnce(leaf[0]!=='studio');}else{promptRatingsOnce(false);closeRatings();}
  $('#section-navigation a[aria-current="page"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  document.body.classList.toggle('asset-library-page',category.id==='assets');
  $('#page-heading').innerHTML = '<h1>'+escapeHtml(pageTitle)+'</h1>';
  const host=$('#workspace-content');
  if(category.id==='home'){host.innerHTML='<div id="home-content"></div>';homeWorkspace.mount($('#home-content'));}
  else if(libraryScreens[mountedRoute]) {host.innerHTML='<div id="screen-content"></div>';libraryScreens[mountedRoute].mount($('#screen-content'));}
  else if(workScreens[mountedRoute]) {host.innerHTML='<div id="screen-content"></div>';workScreens[mountedRoute].mount($('#screen-content'),{restoreCurrent});}
  // The component files screen is folded into the dial's auxiliary list; its old address opens that list.
  else if(category.id==='assets'&&leaf[0]==='components') {modelsDoor.aux=true;location.replace('#assets/models');return;}
  else if(category.id==='director'&&leaf[0]==='stories') {host.innerHTML='<div id="director-stories-content"></div>';directorStories.mount($('#director-stories-content'));}
  else if(category.id==='director'&&['film','canvas'].includes(leaf[0])) {document.body.dataset.barless='true';host.innerHTML='<div id="director-canvas-content" data-view="'+leaf[0]+'"></div>';directorCanvas.mount($('#director-canvas-content'));}
  else if(category.id==='composer') {host.innerHTML='';location.replace('#composer/image');}
  else if(category.id==='reminique') {document.body.dataset.barless='true';host.innerHTML='<div id="reminique-content"></div>';memorySpace.mount($('#reminique-content'));}
  else if(category.id==='synavique') {host.innerHTML='<div id="screen-content"></div>';synaviqueWorkspace.mount($('#screen-content'));}
  else if(category.id==='comfy') {document.body.dataset.barless='true';host.innerHTML='<div id="comfy-content"></div>';newComfy.mount($('#comfy-content'),newComfyLeaves.has(leaf[0])?leaf[0]:'launcher',utilityParams);}
  else if(category.id==='civitai'&&leaf[0]==='studio') {document.body.dataset.barless='true';host.innerHTML='<div id="studio-content"></div>';studio.mount($('#studio-content'));}
  else if(category.id==='civitai'&&leaf[0]==='updates') {document.body.dataset.barless='true';host.innerHTML='<div id="updates-content"></div>';updates.mount($('#updates-content'));}
  else if(category.id==='civitai'&&leaf[0]==='curate') {document.body.dataset.barless='true';host.innerHTML='<div id="curate-content"></div>';curate.mount($('#curate-content'));}
  else if(category.id==='civitai') {document.body.dataset.barless='true';host.innerHTML='<div id="civitai-content"></div>';civitaiSearch.mount($('#civitai-content'));}
  else {document.body.dataset.barless='true';host.innerHTML='<div id="utilities-content"></div>';utilities.mount($('#utilities-content'),category.id,leaf[0],utilityParams);}
  document.title=documentTitle;
  if(changed) window.scrollTo(0,0);
  if(category.id==='home')startupDiagnostics.workspaceReady();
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
window.addEventListener('hashchange',()=>{assetNavigation.sync();synaviqueRoute();});
window.addEventListener('popstate',()=>{
  // Consumed work links may have identical hashes but different history entries.
  const sameWorkPage=mountedRoute===readAssetRoute(location.hash).base&&
    ['edit/image','composer/image','edit/video'].includes(mountedRoute);
  assetNavigation.sync({force:sameWorkPage});synaviqueRoute();
});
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
