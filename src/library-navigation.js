import { t } from './i18n.js';
import './locales/shell.js';

export function libraryNavigationLeaves(leaves=[]){
  const order=['images','videos','music','prompts','models','characters','canvas','production'];
  return leaves.filter(leaf=>leaf[0]!=='components').slice().sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));
}

// Supporting model files keep their existing route and visibility preference;
// only their position within the library changes.
export function renderModelLibraryTabs({active='models',componentsVisible=false}={}){
  const rows=[['models','navModels'],...(componentsVisible?[['components','navComponents']]:[])];
  return `<nav class="model-library-tabs" data-model-library-tabs aria-label="${t('shell.modelLibraryTabs')}">${rows.map(([route,label])=>`<a href="#assets/${route}"${route===active?' aria-current="page"':''}>${t('shell.'+label)}</a>`).join('')}</nav>`;
}
