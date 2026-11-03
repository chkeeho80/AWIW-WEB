import {t,getLocale} from './i18n.js';
import './locales/director-start.js';
import {renderComposerStart} from './composer-start.js';
import {renderIcon} from './icons.js';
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
export function renderDirectorStart({kind='film',items=[],openAttributes,newAttributes,workAttributes,workActionPrefix='ff',workAction='open',disabled=false,allowNew=['film','ai-influencer'].includes(kind),statusHtml='',toolsHtml='',limit=24}={}){
  if(!kinds.has(kind)||!['ff','ai','dp'].includes(workActionPrefix)||!identifier(workAction)||!Number.isSafeInteger(limit)||limit<1||limit>60)throw new TypeError('Choose a supported Director start view.');
  const rows=directorStartItems(items),visible=rows.slice(0,limit);
  const content=visible.length?`<section class="director-start-library" aria-label="${esc(tr('recent'))}"><header><h3>${esc(tr('recent'))}</h3><span>${esc(tr('shown',{count:visible.length,total:rows.length}))}</span></header><div class="director-start-grid">${visible.map(item=>{
    const name=item.name||item.title||tr('untitled'),thumbnail=directorStartThumbnail(item),when=time(item);
    const attributes=workAttributes?workAttributes(item):`data-${workActionPrefix}-action="${workAction}" data-${workActionPrefix}-project="${esc(item.id)}"`;
    return `<button type="button" class="director-start-card" ${attributes} aria-label="${esc(tr('openWork',{name}))}"${disabled?' disabled':''}><span class="director-start-thumbnail"><span class="director-start-placeholder" aria-hidden="true">${renderIcon(icons[kind],{size:28})}</span>${thumbnail?`<img data-director-work-thumbnail src="${esc(thumbnail)}" alt="" loading="lazy" decoding="async">`:''}</span><span class="director-start-card-copy"><strong>${esc(name)}</strong>${when?`<time datetime="${esc(new Date(when).toISOString())}">${esc(new Date(when).toLocaleDateString(getLocale()))}</time>`:''}</span></button>`;
  }).join('')}</div></section>`:'';
  return `<div class="director-start" data-director-start="${esc(kind)}">${renderComposerStart({kind:'director-'+kind,title:tr(kind+'Title'),description:tr(kind+'Description'),openAttributes,openDisabled:disabled,toolsHtml,statusHtml,choices:[{label:tr('new'),description:tr(allowNew?kind+'NewHelp':'preparing'),icon:icons[kind],attributes:newAttributes||`data-${workActionPrefix}-action="new"`,disabled:disabled||!allowNew}],contentHtml:content})}</div>`;
}
export function bindDirectorStartThumbnails(host,{signal}={}){
  host.addEventListener('error',event=>{if(event.target.matches?.('[data-director-work-thumbnail]'))event.target.hidden=true;},{capture:true,signal});
}
