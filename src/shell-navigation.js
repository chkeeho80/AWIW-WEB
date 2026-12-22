import { t } from '../shared/i18n.js';
import './locales/shell.js';

// Route IDs stay independent of the current display language.
export const categories = [
  {id:'assets',name:'navAssets',label:'assetsLabel',leaves:[['models','navModels','models'],['components','navComponents','components'],['images','navImages','imageAssets'],['videos','navVideos','videoAssets'],['music','navAudioAssets','musicAssets'],['characters','navCharacterAssets','characterAssets'],['film','navCanvasAssets','canvasAssets']]},
  {id:'composer',name:'navComposer',label:'promptsLabel',leaves:[['image','navImage','imageComposer'],['video','navVideo','videoComposer'],['motion','navMotion','motionComposer'],['music','navMusic','musicComposer'],['voice','navVoice','voiceComposer'],['character-studio','navCharacterStudio','characterStudio']]},
  {id:'director',name:'navDirector',label:'directorLabel',leaves:[['film','navFilm','directorFilm'],['canvas','navCanvas','directorCanvas'],['stories','navStories','directorStories']]},
  {id:'edit',name:'navEdit',label:'editLabel',leaves:[['image','navImage','imageEditor'],['video','navVideo','videoEditor']]},
  {id:'comfy',name:'navComfy',label:'comfyLabel',leaves:[['launcher','navLauncher','launcher'],['workspace','navWorkspace','workspace'],['model-hub','navModelHub','modelHub'],['updates','navUpdates','comfyUpdates'],['custom-nodes','navCustomNodes','nodes'],['console','navConsole','console']]},
  {id:'civitai',name:'navCivitai',label:'civitaiLabel',leaves:[['curate','navCurate','curate'],['search','navSearch','search'],['studio','navStudio','studio'],['updates','navUpdates','civitaiUpdates']]},
  {id:'synavique',name:'navSynavique',label:'synaviqueLabel',leaves:[['chat','navSynaviqueChat','synaviqueChat']]},
  {id:'reminique',name:'navReminique',label:'reminiqueLabel',leaves:[['space','navReminiqueSpace','reminiqueSpace']]},
  {id:'home',name:'navHome',label:'homeWorkspace',leaves:[['overview','navHome','homeWorkspace']]},
  {id:'tasks',name:'tasksTitle',utility:true,leaves:[['all','tasksTitle','tasks']]},
  {id:'activity',name:'activityTitle',utility:true,leaves:[['all','activityTitle','activity']]},
  {id:'settings',name:'navSettings',utility:true,leaves:[['general','navGeneral','general'],['ai-connections','navAiConnections','aiConnections'],['civitai','navCivitai','civitaiSettings'],['youtube','navYouTube','youtubeSettings'],['downloads','navDownloads','downloads'],['updates','navAppUpdates','appUpdates']]},
];

// Moving a workspace keeps saved links and their query context usable.
export function canonicalWorkspaceRoute(value = '') {
  return String(value).replace(/^#/, '')
    // Works, Set studio, Radio drama and the earlier AI influencer and Music video pages are gone: Director is its films.
    .replace(/^(?:composer|director)\/(?:music-video|radio|works|set-studio|blender|ai-influencer)(?=\?|$).*/, 'director/film')
    // The Library's films were once under "canvas". (Director › Canvas is its own page again since 2026-12-14: the cards behind a film.)
    .replace(/^assets\/canvas(?=\?|$)/, 'assets/film')
    .replace(/^director\/character-studio(?=\?|$)/, 'composer/character-studio')
    // Stock video keys moved from Settings into Create › Motion, where they are used.
    .replace(/^settings\/stock(?=\?|$)/, 'composer/motion')
    // The Prompt composer and the Library's Prompts screen are gone: prompts are written where pictures are made,
    // and a picture or video keeps its own prompt.
    .replace(/^composer\/prompt(?=\?|$)/, 'composer/image')
    .replace(/^assets\/prompts(?=\?|$)/, 'assets/images')
    // Synavique reads its own address: the bare name opens its first page.
    .replace(/^synavique(?=\?|$)/, 'synavique/chat');
}

export function navigationGroups(items = categories) {
  const order = ['home','assets','composer','edit','director','civitai','comfy','synavique','reminique'];
  return { workspaces: items.filter(category => !category.utility).sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)), utilities: items.filter(category => category.utility) };
}

export const categoryName = category => t('shell.' + category.name);
export const leafName = leaf => t('shell.' + leaf[1]);

export function navigationTitles(category, leaf) {
  const categoryTitle = categoryName(category), pageTitle = leafName(leaf);
  const headerTitle = category.id==='edit'&&['image','video'].includes(leaf[0])?t('shell.'+leaf[0]+'EditorTitle')
    :category.id==='settings'?categoryTitle:['tasks','activity'].includes(category.id)?t('shell.navRecords'):pageTitle;
  const parts = ['tasks', 'activity'].includes(category.id) ? [pageTitle] : [pageTitle, categoryTitle];
  return {categoryTitle, pageTitle, headerTitle, documentTitle: [...parts, 'AWIW'].join(' · ')};
}
