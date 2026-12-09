import { recordTabs } from './records-presentation.js';
import { createGallery } from './gallery.js';
import { createComponentPreferences, assetLeavesWithComponents } from './component-preferences.js';
import { createComposerWorkStore } from './composer-work-store.js';
import { createLazyWorkspace, createWorkspacePreparation } from './lazy-workspace.js';
import { createStartupDiagnostics } from './startup-diagnostics.js';
import { createUtilityWorkspaces } from './utility-workspaces.js';
import { createCivitai } from './civitai.js';
import { createCivitaiUpdates } from './civitai-updates.js';
import { createCivitaiCurate } from './civitai-curate.js';
import { createContentRatingControl } from './civitai-content-ratings.js';
import { createAppUpdates, createAppUpdateIndicator } from './app-updates.js';
import { t, getLocale, setLocale, translateDocument } from './i18n.js';
import './locales/shell.js';
import { categories, categoryName, leafName, navigationTitles, navigationGroups, canonicalWorkspaceRoute } from './shell-navigation.js';
import { captureAssetOrigin } from './asset-detail.js';
import { createAssetNavigation, readAssetRoute } from './asset-navigation.js';
import { createAssetActivity } from './asset-activity.js';
import { createGlobalTaskStatus } from './global-task-status.js';
import { createSidebar, sidebarMobileViewport } from './sidebar.js';
import { createHomeWorkspace } from './home-workspace.js';
import { createShellSearch } from './shell-search.js';
import { renderModelLibraryTabs, libraryNavigationLeaves } from './library-navigation.js';
import { createResourceMonitor } from './resource-monitor.js';
import { createComfyStatus } from './comfy-status.js';
import { initializeMotionPreference, setMotionReduced, isMotionReduced } from './motion.js';
import { bindCreateWashCarry } from './stage-motion.js';
import { createRouteTransition, routeMotionKind } from './route-transition.js';
import { createBrowserPreferences } from './browser-preferences.js';
import { createNotifications } from './notifications.js';
import { mountShellPresentation } from './shell-presentation.js';
import { mountComposerTooltips } from './composer-controls.js';
import { mountMcpOperationApprovals } from './mcp-operation-approvals.js';
import { mountCivitaiVisitLinks } from './civitai-visit-links.js';
import { renderIcon as icon, renderNavigationIcon } from './icons.js';
import { navTile, navTileIds, createNavTiles } from './nav-tiles.js';

initializeMotionPreference();
bindCreateWashCarry();
const startupDiagnostics=createStartupDiagnostics({readRoute:()=> '#'+canonicalWorkspaceRoute(location.hash)});
const browserPreferences=createBrowserPreferences({readTheme:()=>window.awiwTheme.get(),saveTheme:value=>window.awiwTheme.set(value),readLocale:getLocale,saveLocale:setLocale,readMotion:isMotionReduced,saveMotion:setMotionReduced,readUiScale:()=>window.awiwUiScale.get(),saveUiScale:value=>{window.awiwUiScale.set(value);return window.awiwUiScale.snapshot().persisted;}});
const shellPresentation = new AbortController();
mountShellPresentation(document, shellPresentation.signal);
mountComposerTooltips(document, shellPresentation.signal);
mountCivitaiVisitLinks({ signal: shellPresentation.signal });
const mcpOperationApprovals = mountMcpOperationApprovals();

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const notifications = createNotifications({host:$('#toast'),getBottomOffset:()=>{
  // A Create page's composer floats above the window's bottom edge: stand clear of the whole composer.
  const dock = document.querySelector('[data-sf-composer]');
  if (dock?.offsetHeight) return Math.max(16, window.innerHeight - dock.getBoundingClientRect().top + 12);
  const footer = document.querySelector('.composer-execution, .settings-form-actions, .activity-tools');
  const bounds = footer?.getBoundingClientRect();
  return bounds?.height && bounds.bottom >= window.innerHeight - 1 ? window.innerHeight - bounds.top + 12 : 16;
}});
const toast = notifications.show;
const state = {category:'assets',leaf:'models',navOpen:false,lastLeaves:{}};
const componentPreferences = createComponentPreferences({onChange:componentsPreferenceChanged});
// Hidden leaves keep their routes for saved links but leave the sidebar (Set studio now holds Sets, Location tours and Blender).
const visibleLeaves = category => category.id === 'assets' ? libraryNavigationLeaves(assetLeavesWithComponents(category.leaves, componentPreferences.get().visible)) : category.leaves.filter(leaf => !leaf[3]?.hidden);
let mountedRoute='',mountedUtilityQuery='',homeNavigationHash='';
// Create and Edit keep the current work while this application window is running.
// A fresh application document starts each category with a clean editor;
// durable saved works remain available from the work picker.
const visitedWorkRoutes=new Set();
const assetNavigation=createAssetNavigation({location,history,capture:captureAssetOrigin,apply:applyAssetRoute});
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
const lazyWorkspaceOptions = {text:key=>t('shell.'+key),onError:message=>toast(message,{kind:'error'}),onReady:()=>startupDiagnostics.workspaceReady()};
// Render-only workspaces use the same first-paint/retry owner as composers.
// Their module graph and stylesheet group must not block the initial shell.
const renderOnMount = workspace => ({...workspace,mount:(target,...args)=>{
  target.innerHTML=workspace.render(...args);return workspace.mount(target,...args);
}});
const imageWorkspaceStyles=['/src/composer-image.css','/src/image-remix.css','/src/image-editor.css','/src/image-postprocessing.css','/src/image-edit-source-picker.css','/src/composer-lora-picker.css','/src/prompt-ai.css','/src/studio-image.css','/src/create-studio-v2.css','/src/create-stage-frame.css','/src/edit-workbench.css','/src/edit-studio-v2.css','/src/edit-stage-frame.css','/src/edit-ai-stage.css','/src/composer-loras.css'];
const videoWorkspaceStyles=['/src/composer-video.css','/src/composer-video-moves.css','/src/composer-video-guidance.css','/src/video-ideas.css','/src/composer-video-upscale.css','/src/composer-video-assets.css','/src/composer-video-audio.css','/src/composer-video-workbench.css','/src/composer-lora-picker.css','/src/studio-video.css','/src/video-studio-v2.css','/src/composer-loras.css','/src/create-stage-frame.css'];
const promptWorkspaceStyles=['/src/prompts.css','/src/prompt-ai.css','/src/studio-prompts.css','/src/studio-prompt-composer.css','/src/writing-studio-v2.css'];
const directorWorkspaceStyles=['/src/director-start.css','/src/director-v2.css'];
const prepareWorkspace = createWorkspacePreparation();
const videoComposer = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./composer-video.js'),create:module=>module.createVideoComposer({icon,escapeHtml,toast,navigate,openWorkflow:data=>comfy.openWorkflow(data)}),styles:videoWorkspaceStyles});
const videoEditor = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./edit-video.js'),create:module=>module.createVideoEditor({icon,escapeHtml,toast,navigate}),styles:['/src/edit-video.css','/src/edit-workbench.css','/src/edit-studio-v2.css']});
// (What the canvases made, as a space of the library of its own. It took the place of the production flow screen, which is gone.)
// Library › Images as one table (library-table.js). The three-column screen stays as the tidy screen; which of the two opens is remembered.
let imagesSurface='';
// A picture asked for from another screen: the table opens it once it is there, and says when it was put away.
const tableDoor={want:'',open:null,close:null,closed:()=>{if(readAssetRoute(location.hash).target)assetNavigation.changed(null,{replace:true});}};
const libraryTable = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-table.js'),create:module=>module.createLibraryTable({escapeHtml,toast,openImage:data=>imageComposer.openImage(data),openVideo:data=>videoComposer.openImage(data),openPromptReference:data=>imageComposer.openPhoto(data),door:tableDoor,openCreate:()=>navigate('composer','image'),openModel:id=>showModel(id,{fromDetail:true}),openMotion:data=>motionComposer.openAsset(data),openStudio:data=>studio.open(data),openWorkflow:data=>comfy.openWorkflow(data),openMetadataWorkflow:data=>comfy.openMetadataWorkflow(data),openImageSettings:data=>imageComposer.openSettings(data)}),styles:['/src/library-table.css']});
// Library › Videos as film strips (library-reel.js). The three-column screen stays for what the strips do not do yet; it is opened from them.
let videosOld=false;const reelDoor={want:'',open:null,close:null};
const libraryReel = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-reel.js'),create:module=>module.createLibraryReel({escapeHtml,toast,door:reelDoor,openOld:()=>{videosOld=true;renderRoute();},openEdit:data=>videoEditor.openAsset(data),openMotion:data=>motionComposer.openAsset(data),sendVideo:data=>videoComposer.receiveVideo(data),openSettings:data=>videoComposer.openSettings(data),openWorkflow:data=>comfy.openWorkflow(data),openMusicVideoWork:id=>musicVideoComposer.openWork(id),openModel:id=>showModel(id,{fromDetail:true}),openPrompt:promptToImage,onDetailChange:assetNavigation.changed}),styles:['/src/library-reel.css']});
// Library › Models as a dial (library-dial.js).
const dialDoor={want:'',aux:false,open:null,close:null};
const libraryDial = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-dial.js'),create:module=>module.createLibraryDial({escapeHtml,toast,door:dialDoor,openImage:id=>showImage(id,{fromDetail:true}),openPrompt:promptToImage,openLora:data=>comfy.openLora(data),openSearch:q=>civitai.openSearch(q),onDetailChange:assetNavigation.changed,
    navigate}),styles:['/src/library-dial.css']});
const libraryCanvas = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./library-canvas.js'),create:module=>module.createLibraryCanvas({icon,escapeHtml}),styles:['/src/library-canvas.css']});
const characterAssets = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./character-assets.js'),create:module=>module.createCharacterAssets({icon,escapeHtml,openMedia:showImage}),
  styles:['/src/character-assets.css']});
const imageComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('composer-works'),
  load:()=>import('./composer-image.js'),create:module=>module.createImageComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore,receiveCharacterEdit:data=>characterStudio.receiveEditedAsset(data),openWorkflow:data=>comfy.openWorkflow(data),openVideo:data=>videoComposer.openImage(data)}),styles:imageWorkspaceStyles});
const synaviqueWorkspace = createLazyWorkspace({...lazyWorkspaceOptions,
  prepare:()=>prepareWorkspace('synavique'),
  load:()=>import('./synavique.js'),create:module=>module.createSynaviqueWorkspace({icon,escapeHtml,toast,navigate}),styles:['/src/synavique.css']});
const directorComposer = createLazyWorkspace({...lazyWorkspaceOptions,
  prepare:()=>prepareWorkspace('director'),
  load:()=>import('./director-film-workspace.js'),create:module=>module.createDirectorFilmWorkspace({icon,escapeHtml,toast,navigate}),
  styles:['/src/composer-director.css',...directorWorkspaceStyles]});
const characterStudio = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./character-studio.js'),create:module=>module.createCharacterStudio({icon,escapeHtml,toast,navigate,openMedia:showImage,openImageEdit:async data=>{const {createCharacterEditSession}=await import('./character-edit-session.js'),characterEdit=createCharacterEditSession(data);return imageComposer.openImage({assetId:characterEdit.context.sourceAssetId,environmentId:characterEdit.context.environmentId,name:characterEdit.context.characterName,characterEdit});},openInfluencer:data=>navigate('director/ai-influencer?characterId='+encodeURIComponent(data.characterId))}),
  styles:['/src/character-studio.css','/src/character-studio-v2.css','/src/character-stage.css','/src/character-room.css','/src/create-stage-frame.css','/src/composer-lora-picker.css','/src/composer-loras.css']});
const aiInfluencer = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./ai-influencer.js'),create:module=>module.createAiInfluencer({icon,toast,navigate,workStore:composerWorkStore,openVideo:data=>videoComposer.openSettings(data)}),
  styles:['/src/ai-influencer.css',...directorWorkspaceStyles]});
const aiInfluencerCreate = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./ai-influencer-create.js'),create:module=>module.createAiInfluencerCreate({icon,toast,navigate,workStore:composerWorkStore}),
  styles:['/src/ai-influencer-create.css',...directorWorkspaceStyles]});
// Film is the new direct-editing workspace. The previous experimental Film
// (directorComposer) stays reachable as a backup at director/film?legacy=1
// and for links that open one of its saved projects.
// Director opens on its canvas; the earlier Director screens stay in the menu beside it.
const blenderHouses=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('blender-houses'),load:()=>import('./blender-houses.js'),create:module=>module.createBlenderHousesPage({escapeHtml}),styles:['/src/blender-houses.css']});
const directorWorks=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-works.js'),create:module=>module.createDirectorWorks({escapeHtml}),styles:['/src/director-works.css']});
const setStudio=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('blender-houses'),load:()=>import('./set-studio.js'),create:module=>module.createSetStudio({escapeHtml}),styles:['/src/set-studio.css']});
const directorStories=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-stories.js'),create:module=>module.createDirectorStories({escapeHtml,toast,navigate}),styles:['/src/director-stories.css']});
const directorCanvas=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('canvas'),load:()=>import('./director-canvas.js'),create:module=>module.createDirectorCanvas({icon,escapeHtml,toast,navigate}),styles:['/src/director-canvas.css']});
const filmComposer=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('film'),load:()=>import('./composer-film.js'),create:module=>module.createFilmComposer({icon,escapeHtml,toast,navigate}),styles:['/src/composer-film.css']});
const musicVideoComposer=createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('music-video'),load:()=>import('./composer-music-video.js'),create:module=>module.createMusicVideoComposer({icon,escapeHtml,toast,navigate}),styles:['/src/composer-music-video.css']});
const radioSavedWorkspace=createLazyWorkspace({...lazyWorkspaceOptions,load:()=>import('./director-saved-workspace.js'),create:module=>module.createDirectorSavedWorkspace({kind:'radio',navigate}),styles:[...directorWorkspaceStyles,'/src/director-saved-v2.css']});
const musicComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('composer-works'),
  load:()=>import('./composer-music.js'),create:module=>module.createMusicComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore,openMusicVideo:data=>musicVideoComposer.openAsset(data),openWorkflow:data=>comfy.openWorkflow(data)}),styles:['/src/composer-music.css','/src/studio-music.css','/src/writing-studio-v2.css','/src/music-waveform-view.css','/src/create-stage-frame.css']});
const voiceComposer = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('voice'),
  load:()=>import('./composer-voice.js'),create:module=>module.createVoiceComposer({icon,escapeHtml,toast,navigate,workStore:composerWorkStore}),styles:['/src/composer-voice.css','/src/writing-studio-v2.css','/src/music-waveform-view.css','/src/create-stage-frame.css']});
const prompts = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('prompts'),
  load:()=>import('./prompt-library.js'),create:module=>module.createPromptLibrary({icon,escapeHtml,toast,openImagePrompt:data=>imageComposer.openPrompt(data),openComfyPrompt:data=>comfy.openPrompt(data)}),styles:promptWorkspaceStyles});
const motionComposer = createLazyWorkspace({...lazyWorkspaceOptions,
  load:()=>import('./composer-motion.js'),create:module=>module.createMotionComposer({escapeHtml,icon,toast,navigate,workStore:composerWorkStore}),styles:['/src/image-edit-source-picker.css','/src/composer-motion.css','/src/create-stage-frame.css']});
const mediaOptions={icon,escapeHtml,toast,navigate,openMusicVideo:data=>musicVideoComposer.openAsset(data),openMusicVideoWork:id=>musicVideoComposer.openWork(id),openMedia:showImage,openImage:data=>imageComposer.openImage(data),openImageSettings:data=>imageComposer.openSettings(data),openVideo:data=>videoComposer.openImage(data),sendVideo:data=>videoComposer.receiveVideo(data),openVideoEdit:data=>videoEditor.openAsset(data),openVideoSettings:data=>videoComposer.openSettings(data),openMusic:data=>musicComposer.openAsset(data),openVoice:data=>voiceComposer.openAsset(data),openPromptReference:data=>imageComposer.openPhoto(data),openModel:showModel,onDetailChange:assetNavigation.changed,openSearch:query=>civitai.openSearch(query),openWorkflow:data=>comfy.openWorkflow(data),openMetadataWorkflow:data=>comfy.openMetadataWorkflow(data),openStudio:data=>studio.open(data),openMotion:data=>motionComposer.openAsset(data)};
const assets = createGallery({...mediaOptions,mediaType:'image'});
const videoAssets = createGallery({...mediaOptions,mediaType:'video'});
const musicAssets = createGallery({...mediaOptions,mediaType:'audio'});
const civitai = createCivitai({icon,escapeHtml,toast,navigate,openContentRatings:()=>contentRatings.open(),openPrompt:promptToImage,openModel:showModel,openGallery:()=>navigate('assets/images')});
let studioInstance;
const lazyStudio=createLazyWorkspace({...lazyWorkspaceOptions,load:()=>import('./civitai-studio.js'),create:module=>{
  studioInstance=module.createCivitaiStudio({icon,escapeHtml,toast,navigate,openGallery:id=>id?showImage(id,{mediaType:'image'}):navigate('assets/images')});return renderOnMount(studioInstance);
},styles:['/src/civitai-studio.css','/src/studio-civitai-publishing.css']});
const studio={...lazyStudio,open:data=>lazyStudio.invoke('open',data),setContentRatings:()=>studioInstance?.setContentRatings()};
const lazyComfy=createLazyWorkspace({...lazyWorkspaceOptions,load:()=>import('./comfy.js'),create:module=>renderOnMount(module.createComfy({icon,escapeHtml,toast,navigate,openPrompt:promptToImage,openGallery:data=>{if(data?.id)showImage(data.id,{mediaType:data.mediaType});else navigate('assets/images');},onEnvironmentsChanged:()=>void componentPreferences.refresh({force:true}),onEnvironmentSelected:(id,name)=>comfyStatus.setEnvironment(id,name,{followDefault:!id})})),
  styles:['/src/comfy.css','/src/comfy-launcher.css','/src/comfy-workspace.css','/src/comfy-node-guide.css','/src/comfy-execution.css','/src/comfy-manager.css','/src/comfy-model-hub.css','/src/comfy-terminal.css','/src/comfy-workbench.css','/src/studio-comfy.css','/src/studio-comfy-manager.css','/src/studio-comfy-model-hub.css','/src/studio-comfy-workspace.css','/src/studio-comfy-launcher.css','/src/studio-comfy-console.css']});
const comfy={...lazyComfy,openLora:data=>lazyComfy.invoke('openLora',data),openWorkflow:data=>lazyComfy.invoke('openWorkflow',data),openMetadataWorkflow:data=>lazyComfy.invoke('openMetadataWorkflow',data)};
const appUpdateIndicator = createAppUpdateIndicator();
const appUpdates = createAppUpdates({escapeHtml,onChange:snapshot=>{
  appUpdateIndicator.refresh(snapshot);
  if(snapshot.available)$('#utility-navigation [data-category="settings"]')?.setAttribute('href','#settings/updates');
}});
const utilities = createUtilityWorkspaces({...lazyWorkspaceOptions,escapeHtml,toast,navigate,openModel:showModel,openMedia:showImage,appUpdates,
  onPhase:phase=>startupDiagnostics.workspacePhase(phase)});
const updates = createCivitaiUpdates({icon,escapeHtml,toast});
const curate = createCivitaiCurate({icon,escapeHtml,toast,navigate,openContentRatings:()=>contentRatings.open(),openPrompt:promptToImage,openSearch:q=>civitai.openSearch(q),openModel:showModel});
const curateWorkspace = createLazyWorkspace({...lazyWorkspaceOptions,prepare:()=>prepareWorkspace('civitai-curate'),load:()=>curate,
  create:workspace=>({mount:target=>{target.innerHTML=workspace.render();workspace.mount(target);},unmount:()=>workspace.unmount()})});
const contentRatings=createContentRatingControl({onChange:prefs=>{civitai.setContentRatings(prefs);curate.setContentRatings(prefs);updates.setContentRatings(prefs);studio.setContentRatings(prefs);}});
const routeTransition=createRouteTransition();
// A plain move to another page is one continuous change; opening an item or redrawing the same page is immediate.
function applyAssetRoute(route,options={}){
  routeTransition.run(route.target||options.force?'':routeMotionKind(mountedRoute,route.base),()=>applyAssetRouteNow(route,options));
}
function applyAssetRouteNow(route,options={}){
  const same=mountedRoute===route.base;
  const utilityQueryChanged=(route.base.startsWith('composer/')||route.base.startsWith('director/')||['activity/all','tasks/all','edit/video','edit/image'].includes(route.base))&&mountedUtilityQuery!==new URLSearchParams(location.hash.split('?')[1]||'').toString();
  const homeEntry=homeNavigationHash===location.hash;if(homeEntry)homeNavigationHash='';
  const imagesWant=route.base==='assets/images'?'table':'';
  if(!same||options.force||utilityQueryChanged||homeEntry||(imagesWant&&imagesSurface!==imagesWant))renderRoute({restoreCurrent:options.restoreCurrent===true&&!homeEntry});
  if(route.base==='assets/images'){if(route.target){if(tableDoor.open)tableDoor.open(route.target.id);else tableDoor.want=route.target.id;}else{tableDoor.want='';tableDoor.close?.();}}
  if(route.base==='assets/models'){if(route.target){if(dialDoor.open)dialDoor.open(route.target.id);else dialDoor.want=route.target.id;}else{dialDoor.want='';dialDoor.close?.();}return;}
  if(route.base!=='assets/videos')videosOld=false;
  if(route.base==='assets/videos'&&!videosOld){if(route.target){if(reelDoor.open)reelDoor.open(route.target.id);else reelDoor.want=route.target.id;}else{reelDoor.want='';reelDoor.close?.();}return;}
  const workspace=route.base==='assets/videos'?videoAssets:route.base==='assets/music'?musicAssets:null;
  if(route.target)workspace?.open(route.target.id,{...options,history:false,navigate:false});
  else if(workspace?.hasDetail())workspace.closeDetail({history:false});
}
function navLink(c) {
  const name=escapeHtml(categoryName(c));
  const leaves=visibleLeaves(c),last=(c.id==='settings'&&appUpdates.snapshot?.available?leaves.find(leaf=>leaf[0]==='updates'):null)||(c.id==='director'?null:leaves.find(leaf=>leaf[0]===state.lastLeaves[c.id]))||leaves[0];
  const active=c.id===state.category,children=active&&c.leaves.length>1?'<div class="nav-subnavigation"'+(c.id==='settings'?' data-settings-navigation':'')+'>'+sectionNavigation(c)+'</div>':'';
  // The collapsed rail shows only icons; its flyout lists a section's pages.
  const flyout=c.id!=='settings'&&leaves.length>1?'<template class="nav-flyout-source">'+visibleLeaves(c).filter(leaf=>c.id!=='assets'||leaf[0]!=='components').map(leaf=>'<a href="#'+c.id+'/'+leaf[0]+'"'+(active&&leaf[0]===(c.id==='assets'&&state.leaf==='components'?'models':state.leaf)?' aria-current="page"':'')+'>'+escapeHtml(leafName(leaf))+'</a>').join('')+'</template>':'';
  return '<div class="nav-group" data-nav-group="'+c.id+'"><a class="nav-item" href="#'+c.id+'/'+last[0]+'" data-category="'+c.id+'" aria-label="'+name+'">'+(navTileIds.includes(c.id)?navTile(c.id):c.id==='home'?icon('grid-2x2'):renderNavigationIcon(c.id))+'<span class="nav-name">'+name+'</span></a>'+children+flyout+'</div>';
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
const sidebar = createSidebar({icon,translate:t});
const resourceMonitor = createResourceMonitor({element:$('#resource-monitor')});
const comfyStatus = createComfyStatus({element:$('#comfy-status')});
createNavTiles();
// Workspaces read as three small groups: what is kept, what is made, and
// what the app connects to.
const navGroupStarts={assets:'navGroupKeep',composer:'navGroupMake',civitai:'navGroupConnect'};
const navGroupCaption=c=>navGroupStarts[c.id]?'<div class="nav-group-caption" role="presentation"><span>'+escapeHtml(t('shell.'+navGroupStarts[c.id]))+'</span></div>':'';
function syncNav() {
  const { workspaces, utilities: utilityCategories } = navigationGroups();
  $('#navigation').innerHTML = workspaces.map(c=>navGroupCaption(c)+navLink(c)).join('');
  const recordsActive=['tasks','activity'].includes(state.category);
  $('#utility-navigation').innerHTML='<div class="nav-group"><a class="nav-item" href="#activity/all" data-category="records" aria-label="'+escapeHtml(t('shell.navRecords'))+'"'+(recordsActive?' aria-current="page"':'')+'>'+navTile('records')+'<span class="nav-name">'+escapeHtml(t('shell.navRecords'))+'</span></a>'+(recordsActive?'<div class="nav-subnavigation" data-records-navigation>'+recordTabs(state.category==='tasks'?'tasks':'history',{scope:new URLSearchParams(location.hash.split('?')[1]||'').get('scope')},getLocale()).map(tab=>'<a href="'+tab.href+'"'+(tab.active?' aria-current="page"':'')+'>'+escapeHtml(tab.label)+'</a>').join('')+'</div>':'')+'</div>'+utilityCategories.filter(c=>c.id==='settings').map(navLink).join('');
  document.querySelectorAll('[data-category]').forEach(a => {if(a.dataset.category === state.category)a.setAttribute('aria-current','page');});
  const modal = state.navOpen && sidebarMobileViewport();
  $('#sidebar').classList.toggle('is-open',modal); $('#shell-main').inert = modal;
  $('#overlay-backdrop').hidden = !modal; document.body.classList.toggle('has-modal',modal);
  $('.mobile-menu').setAttribute('aria-expanded',String(modal));
  sidebar.refresh();
  appUpdateIndicator.refresh();
}
function renderRoute({restoreCurrent=false}={}) {
  const canonicalHash = '#' + canonicalWorkspaceRoute(location.hash);
  if (location.hash && location.hash !== canonicalHash) history.replaceState(history.state, '', canonicalHash);
  startupDiagnostics.beginRoute(canonicalHash);
  homeWorkspace.unmount();
  synaviqueWorkspace.unmount();directorComposer.unmount();characterStudio.unmount();aiInfluencer.unmount();aiInfluencerCreate.unmount();musicVideoComposer.unmount();filmComposer.unmount();directorCanvas.unmount();directorStories.unmount();blenderHouses.unmount();radioSavedWorkspace.unmount();libraryCanvas.unmount();libraryTable.unmount();libraryDial.unmount();characterAssets.unmount();
  assets.unmount();videoAssets.unmount();libraryReel.unmount();musicAssets.unmount();prompts.unmount?.();imageComposer.unmount();videoComposer.unmount();videoEditor.unmount();musicComposer.unmount();voiceComposer.unmount();motionComposer.unmount();civitai.unmount();studio.unmount();updates.unmount();curateWorkspace.unmount();comfy.unmount();utilities.unmount();
  translateDocument();
  let [categoryId,leafId] = readAssetRoute(location.hash).base.split('/');
  const category = categories.find(c=>c.id === categoryId) || categories[0];
  const leaf = category.leaves.find(l=>l[0]===leafId) || (category.id==='director'?null:category.leaves.find(l=>l[0]===state.lastLeaves[category.id])) || category.leaves[0];
  const changed = state.category !== category.id || state.leaf !== leaf[0];
  state.category=category.id; state.leaf=leaf[0]; state.lastLeaves[category.id]=leaf[0]; state.navOpen=false;
  mountedRoute=category.id+'/'+leaf[0];
  const utilityParams=new URLSearchParams(location.hash.split('?')[1]||'');
  if(['composer','edit','director'].includes(category.id)){
    const workRoute=mountedRoute+(category.id==='director'&&leaf[0]==='ai-influencer'&&utilityParams.get('view')==='ai'?'?view=ai':'');
    restoreCurrent=restoreCurrent||visitedWorkRoutes.has(workRoute);
    visitedWorkRoutes.add(workRoute);
  }
  document.documentElement.dataset.studioPage = ({'synavique/chat':'synavique-chat','composer/image':'image','edit/image':'image','edit/video':'video-edit','composer/video':'video','director/canvas':'director-canvas','director/stories':'director-stories','director/blender':'blender-houses','director/film':'director','composer/character-studio':'character-studio','director/ai-influencer':'ai-influencer','composer/music':'music','composer/voice':'voice','composer/motion':'motion','director/music-video':'music-video','director/radio':'radio','assets/models':'models','assets/components':'components','assets/images':'gallery','assets/videos':'video-library','assets/music':'music-library','assets/prompts':'prompts-library','assets/characters':'character-references','comfy/launcher':'comfy-launcher','comfy/workspace':'comfy-workspace','comfy/model-hub':'comfy-model-hub','comfy/updates':'comfy-updates','comfy/custom-nodes':'comfy-nodes','comfy/console':'comfy-console','civitai/curate':'civitai-curate','civitai/search':'civitai-search','civitai/studio':'civitai-studio','civitai/updates':'civitai-updates','tasks/all':'tasks','activity/all':'activity','settings/general':'settings-general','settings/ai-connections':'settings-ai-connections','settings/civitai':'settings-civitai','settings/youtube':'settings-youtube','settings/downloads':'settings-downloads','settings/updates':'settings-updates'})[mountedRoute] || '';
  mountedUtilityQuery=utilityParams.toString();
  syncNav();
  const activityPage=['tasks','activity'].includes(category.id);
  let {pageTitle,headerTitle,documentTitle}=navigationTitles(category,leaf);
  if(['activity','tasks'].includes(category.id)){
    const recordTitle=recordTabs(category.id==='tasks'?'tasks':'history',{scope:utilityParams.get('scope')},getLocale()).find(tab=>tab.active)?.label;
    if(recordTitle){pageTitle=recordTitle;headerTitle=recordTitle;documentTitle=recordTitle+' · AWIW';}
  }
  if(category.id==='settings')headerTitle=leafName(leaf);
  document.body.classList.toggle('activity-page',activityPage);
  document.body.classList.toggle('settings-page',category.id==='settings');
  document.body.classList.toggle('composer-page',['composer','director','edit'].includes(category.id));
  document.body.classList.toggle('director-page',category.id==='director');
  document.body.dataset.workspace=category.id;
  // Create and Edit › Image run to the top edge: no shared top bar, the work floats over the page.
  document.body.dataset.barless=String(category.id==='composer'||(category.id==='edit'&&leaf[0]==='image'));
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
  contentRatings.attach($('#section-navigation'),{enabled:category.id==='civitai',prompt:leaf[0]!=='studio',visible:leaf[0]!=='studio'});
  $('#section-navigation a[aria-current="page"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  const liveModels=category.id==='assets'&&leaf[0]==='models';
  document.body.classList.toggle('asset-library-page',category.id==='assets');
  $('#page-heading').innerHTML = '<h1>'+escapeHtml(pageTitle)+'</h1>';
  const host=$('#workspace-content');
  if(category.id==='home'){host.innerHTML='<div id="home-content"></div>';homeWorkspace.mount($('#home-content'));}
  else if(liveModels) {document.body.dataset.barless='true';host.innerHTML='<div id="library-dial-content"></div>';libraryDial.mount($('#library-dial-content'));}
  // The component files screen is folded into the dial's auxiliary list; its old address opens that list.
  else if(category.id==='assets'&&leaf[0]==='components') {dialDoor.aux=true;location.replace('#assets/models');return;}
  else if(category.id==='assets'&&leaf[0]==='prompts') {host.innerHTML='<div id="prompt-content"></div>';prompts.mount($('#prompt-content'),'saved');}
  else if(category.id==='assets'&&leaf[0]==='canvas') {host.innerHTML='<div id="library-canvas-content"></div>';libraryCanvas.mount($('#library-canvas-content'));}
  else if(category.id==='assets'&&leaf[0]==='characters') {host.innerHTML='<div id="character-assets-content"></div>';characterAssets.mount($('#character-assets-content'));}
  else if(category.id==='assets'&&leaf[0]==='images') {imagesSurface='table';document.body.dataset.barless='true';host.innerHTML='<div id="library-table-content"></div>';libraryTable.mount($('#library-table-content'));}
  else if(category.id==='assets'&&leaf[0]==='videos'&&!videosOld) {document.body.dataset.barless='true';host.innerHTML='<div id="library-reel-content"></div>';libraryReel.mount($('#library-reel-content'));}
  else if(category.id==='assets') {const library=leaf[0]==='videos'?videoAssets:leaf[0]==='music'?musicAssets:assets;host.innerHTML='<div id="assets-content">'+library.render(leaf[0])+'</div>';library.mount($('#assets-content'),leaf[0]);}
  else if(category.id==='composer'&&leaf[0]==='image') {host.innerHTML='<div id="image-composer-content"></div>';imageComposer.mount($('#image-composer-content'),{restoreCurrent,workspace:'create'});}
  else if(category.id==='edit'&&leaf[0]==='image') {host.innerHTML='<div id="image-composer-content"></div>';imageComposer.mount($('#image-composer-content'),{restoreCurrent,workspace:'edit'});}
  else if(category.id==='edit'&&leaf[0]==='video') {host.innerHTML='<div id="video-editor-content"></div>';videoEditor.mount($('#video-editor-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='video') {host.innerHTML='<div id="video-composer-content"></div>';videoComposer.mount($('#video-composer-content'),{restoreCurrent});}
  else if(category.id==='director'&&leaf[0]==='film'&&(utilityParams.has('legacy')||utilityParams.has('project'))) {host.innerHTML='<div id="director-composer-content"></div>';directorComposer.mount($('#director-composer-content'),{restoreCurrent});}
  else if(category.id==='director'&&leaf[0]==='works') {host.innerHTML='<div id="director-works-content"></div>';directorWorks.mount($('#director-works-content'));}
  else if(category.id==='director'&&leaf[0]==='set-studio') {host.innerHTML='<div id="set-studio-content"></div>';setStudio.mount($('#set-studio-content'));}
  else if(category.id==='director'&&leaf[0]==='blender') {host.innerHTML='<div id="blender-house-content"></div>';blenderHouses.mount($('#blender-house-content'));}
  else if(category.id==='director'&&leaf[0]==='stories') {host.innerHTML='<div id="director-stories-content"></div>';directorStories.mount($('#director-stories-content'));}
  else if(category.id==='director'&&leaf[0]==='canvas') {host.innerHTML='<div id="director-canvas-content"></div>';directorCanvas.mount($('#director-canvas-content'));}
  else if(category.id==='director'&&leaf[0]==='film') {host.innerHTML='<div id="film-composer-content"></div>';filmComposer.mount($('#film-composer-content'));}
  else if(category.id==='director'&&leaf[0]==='ai-influencer') {
    if(utilityParams.get('view')==='ai'){host.innerHTML='<div id="ai-influencer-create-content"></div>';aiInfluencerCreate.mount($('#ai-influencer-create-content'),{restoreCurrent});}
    else{host.innerHTML='<div id="ai-influencer-content"></div>';aiInfluencer.mount($('#ai-influencer-content'),{restoreCurrent});}
  }
  else if(category.id==='composer'&&leaf[0]==='music') {host.innerHTML='<div id="music-composer-content"></div>';musicComposer.mount($('#music-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='motion') {host.innerHTML='<div id="motion-composer-content" class="motion-composer-host"></div>';motionComposer.mount($('#motion-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='voice') {host.innerHTML='<div id="voice-composer-content"></div>';voiceComposer.mount($('#voice-composer-content'),{restoreCurrent});}
  else if(category.id==='composer'&&leaf[0]==='character-studio') {host.innerHTML='<div id="character-studio-content"></div>';characterStudio.mount($('#character-studio-content'),{restoreCurrent});}
  else if(category.id==='director'&&leaf[0]==='music-video') {host.innerHTML='<div id="music-video-composer-content"></div>';musicVideoComposer.mount($('#music-video-composer-content'));}
  else if(category.id==='director'&&leaf[0]==='radio') {host.innerHTML='<div id="radio-saved-content"></div>';radioSavedWorkspace.mount($('#radio-saved-content'),{restoreCurrent});}
  else if(category.id==='composer') {host.innerHTML='';location.replace('#composer/image');}
  else if(category.id==='synavique') {host.innerHTML='<div id="synavique-content"></div>';synaviqueWorkspace.mount($('#synavique-content'));}
  else if(category.id==='comfy') {host.innerHTML='<div id="comfy-content"></div>';comfy.mount($('#comfy-content'),leaf[0]);}
  else if(category.id==='civitai'&&leaf[0]==='studio') {host.innerHTML='<div id="studio-content"></div>';studio.mount($('#studio-content'));}
  else if(category.id==='civitai'&&leaf[0]==='updates') {host.innerHTML='<div id="updates-content">'+updates.render()+'</div>';updates.mount($('#updates-content'));}
  else if(category.id==='civitai'&&leaf[0]==='curate') {host.innerHTML='<div id="curate-content"></div>';curateWorkspace.mount($('#curate-content'));}
  else if(category.id==='civitai') {host.innerHTML='<div id="civitai-content">'+civitai.render(leaf[0])+'</div>';civitai.mount($('#civitai-content'),leaf[0]);}
  else {host.innerHTML='<div id="utilities-content"></div>';utilities.mount($('#utilities-content'),category.id,leaf[0],utilityParams);}
  document.title=documentTitle;
  if(changed) window.scrollTo(0,0);
  if(category.id==='home'||(category.id==='assets'&&['models','components','images','videos','music'].includes(leaf[0]))||(category.id==='civitai'&&!['studio','curate'].includes(leaf[0])))startupDiagnostics.workspaceReady();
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
document.addEventListener('change',async e=>{
  const field=e.target.name==='appearance-theme'?'theme':e.target.id==='reduce-motion'?'reducedMotion':e.target.id==='language-select'?'locale':null;
  if(!field)return;
  try{
    const result=await browserPreferences.saveBrowserSettings({[field]:field==='reducedMotion'?e.target.checked:e.target.value});
    if(field==='locale')$('#language-select')?.focus();
    if(!result.persisted)toast(t('shell.storageUnavailable'),{kind:'error'});
  }catch(error){toast(error.message,{kind:'error'});}
});
window.addEventListener('awiw:languagechange',()=>{ notifications.clear();shellSearch.refresh();assetActivity.refresh();globalTaskStatus.refresh();assetNavigation.sync({force:true,restoreCurrent:true}); });
document.addEventListener('awiw:civitai-ratings-changed',()=>{void contentRatings.load();});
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
const assetActivity=createAssetActivity({element:$('#asset-activity'),navigate,showIndicator:false,
  shouldObserve:()=>canonicalWorkspaceRoute(location.hash).split('?')[0]==='assets/models'});
const globalTaskStatus=createGlobalTaskStatus({element:$('#global-task-status'),navigate});
window.addEventListener('pagehide',event=>{if(!event.persisted){shellPresentation.abort();shellSearch.dispose();homeWorkspace.unmount();assetActivity.dispose();globalTaskStatus.dispose();componentPreferences.dispose();resourceMonitor.dispose();comfyStatus.dispose();mcpOperationApprovals.dispose();appUpdates.dispose();appUpdateIndicator.dispose();}});
window.addEventListener('focus',()=>void componentPreferences.refresh());
if(!location.hash)history.replaceState(history.state,'','#home/overview');
assetNavigation.sync({force:true});
startupDiagnostics.shellReady();
void componentPreferences.refresh();
appUpdates.start();
