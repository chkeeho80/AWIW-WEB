import {t} from './i18n.js';
import './locales/director-start.js';
import {renderComposerStart} from './composer-start.js';
import {renderComposerRecentWorks,bindComposerRecentImages} from './composer-recent.js';
import {workEscape as esc} from './composer-workbar.js';

const kinds=new Set(['film','ai-influencer','music-video','radio']);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const tr=(key,values)=>t('directorStart.'+key,values);
const icons={film:'director-board','ai-influencer':'sparkles','music-video':'music',radio:'radio'};
const time=value=>Math.max(0,...['updatedAt','savedAt','createdAt'].map(key=>Date.parse(value?.[key])||0));

export function directorStartItems(items=[]){
  const seen=new Set();
  return items.filter(item=>item&&identifier(item.id)&&!item.deletedAt&&!item.purgedAt&&!item.trashed&&!seen.has(item.id)&&(seen.add(item.id),true))
    .slice().sort((left,right)=>time(right)-time(left)||left.id.localeCompare(right.id));
}
export function directorStartThumbnail(item){
  if(identifier(item?.thumbnailAssetId))return '/api/gallery/images/'+encodeURIComponent(item.thumbnailAssetId)+'/thumbnail';
  const value=item?.thumbnailUrl;
  return typeof value==='string'&&/^\/api\/(?:gallery\/images\/[A-Za-z0-9_-]+\/(?:thumbnail|file)|comfy\/environments\/[A-Za-z0-9_-]+\/video\/sources\/[A-Za-z0-9_-]+\/file)$/.test(value)?value:'';
}
export function renderDirectorStart({kind='film',items=[],openAttributes,newAttributes,workAttributes,workActionPrefix='ff',workAction='open',disabled=false,allowNew=['film','ai-influencer'].includes(kind),statusHtml='',toolsHtml='',limit=10}={}){
  if(!kinds.has(kind)||!['ff','ai','dp'].includes(workActionPrefix)||!identifier(workAction)||!Number.isSafeInteger(limit)||limit<1||limit>60)throw new TypeError('Choose a supported Director start view.');
  const content=renderComposerRecentWorks({items:directorStartItems(items).slice(0,Math.min(limit,10)),kind:'director-'+kind,icon:icons[kind],disabled,
    attributesFor:item=>workAttributes?workAttributes(item):`data-${workActionPrefix}-action="${workAction}" data-${workActionPrefix}-project="${esc(item.id)}"`});
  return `<div class="director-start" data-director-start="${esc(kind)}">${renderComposerStart({kind:'director-'+kind,title:tr(kind+'Title'),description:tr(kind+'Description'),openAttributes,openDisabled:disabled,toolsHtml,statusHtml,choices:[{label:tr('new'),description:tr(allowNew?kind+'NewHelp':'preparing'),icon:icons[kind],attributes:newAttributes||`data-${workActionPrefix}-action="new"`,disabled:disabled||!allowNew}],contentHtml:content})}</div>`;
}
export function bindDirectorStartThumbnails(host,{signal}={}){
  return bindComposerRecentImages(host,{signal});
}
