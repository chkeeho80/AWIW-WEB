import { renderIcon, resolveIconName } from './icons.js';
import { getLocale } from '../shared/i18n.js';
import { workEscape, workText } from './composer-workbar.js';
import { composerStartText } from './composer-start.js';

export const COMPOSER_RECENT_LIMIT = 5;

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const stamp = item => Math.max(...[item?.updatedAt, item?.savedAt, item?.createdAt].map(value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0));
const visible = item => item && identifier(item.id) && !item.purgedAt && !item.trashed && (!item.deletedAt || Date.parse(item.restoredAt || '') > Date.parse(item.deletedAt));

// A recent list is a view of saved records, never a separate store or a source
// of work activation. Keep caller-owned records and ordering untouched.
export function composerRecentItems(items = []) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(item => visible(item) && !seen.has(item.id) && (seen.add(item.id), true)).map((item, index) => ({ item, index }))
    .sort((a, b) => stamp(b.item) - stamp(a.item) || a.index - b.index).slice(0, COMPOSER_RECENT_LIMIT).map(row => row.item);
}

export function composerRecentThumbnail(item) {
  if (identifier(item?.thumbnailAssetId)) return '/api/gallery/images/' + encodeURIComponent(item.thumbnailAssetId) + '/thumbnail';
  // Work documents cannot supply remote URLs, arbitrary API routes, data URLs
  // or filesystem paths to a landing-page image element.
  return typeof item?.thumbnailUrl === 'string' && /^\/api\/gallery\/images\/[A-Za-z0-9_-]{1,200}\/thumbnail$/.test(item.thumbnailUrl) ? item.thumbnailUrl : '';
}

// Only existing read-only media owners may supply a preview. A work snapshot
// cannot turn a start screen into an arbitrary URL or filesystem loader.
export function composerRecentMediaUrl(value) {
  if(typeof value!=='string'||value.length>2400||!value.startsWith('/api/')||/[\\\u0000-\u0020]/.test(value))return '';
  let url;try{url=new URL(value,'http://localhost');}catch{return '';}
  if(url.origin!=='http://localhost'||url.hash)return '';
  const id='[A-Za-z0-9_-]{1,200}',simple=new RegExp('^/api/(?:gallery/images/'+id+'/(?:thumbnail|file|preview|audio)|voice/(?:sources|runs)/'+id+'/file|image-postprocessing/sources/'+id+'/file|comfy/environments/'+id+'/(?:(?:video|music)/sources/'+id+'/file|video/project-exports/'+id+'/(?:file|preview)|video/project-sources/(?:asset/'+id+'|job/'+id+'/[0-9]{1,5})/file|image-edit/results/'+id+'/file|image/edit/(?:sources|results)/'+id+'/file))$');
  if(simple.test(url.pathname)&&!url.search)return value;
  if(new RegExp('^/api/edit-video/(?:sources|jobs)/'+id+'/(?:file|poster)$').test(url.pathname)&&!url.search)return value;
  if(new RegExp('^/api/comfy/environments/'+id+'/output$').test(url.pathname)){
    const keys=[...url.searchParams.keys()];
    if(keys.length===2&&keys.includes('promptId')&&keys.includes('index')&&identifier(url.searchParams.get('promptId'))&&/^\d{1,5}$/.test(url.searchParams.get('index')||''))return value;
  }
  return '';
}

export function composerRecentPreview(item) {
  const value=item?.preview;
  if(value?.type==='text'&&typeof value.text==='string'&&value.text.trim())return {type:'text',text:value.text.slice(0,1200)};
  if(['image','video','audio'].includes(value?.type)){
    const src=composerRecentMediaUrl(value.src);
    if(src)return {type:value.type,src,poster:composerRecentMediaUrl(value.poster),source:value.source==='input'||value.provenance==='source'?'input':'output'};
  }
  const thumbnail=composerRecentThumbnail(item);
  return thumbnail?{type:'image',src:thumbnail,source:'output'}:null;
}

const previewStatus = value => ['loading','pending','unavailable'].includes(value)?value:'no-result';
const sourcePreviewLabel=preview=>composerStartText(preview?.type==='video'?'sourceVideo':'sourcePreview');
const previewLabel=(preview,status)=>preview?.source==='input'?sourcePreviewLabel(preview):composerStartText(preview?.type==='audio'?'audioResult':preview?.type==='text'?'textResult':status==='unavailable'?'previewUnavailable':preview||status==='loading'?'previewLoading':status==='pending'?'resultPending':'noResult');
function mediaMarkup(preview,status,icon,title){
  const fallback=`<span class="composer-recent-placeholder" aria-hidden="true">${renderIcon(icon,{size:26})}<small data-composer-recent-status>${workEscape(previewLabel(preview,status))}</small></span>`;
  if(preview?.type==='text')return `<span class="composer-recent-text">${workEscape(preview.text)}</span>`;
  const media=preview?.type==='image'?`<img data-composer-recent-image src="${workEscape(preview.src)}" alt="" loading="lazy" decoding="async">`:preview?.type==='video'?`<video data-composer-recent-video data-composer-recent-src="${workEscape(preview.src)}"${preview.poster?` poster="${workEscape(preview.poster)}"`:''} preload="none" muted playsinline aria-label="${workEscape(title)}"></video>`:'';
  return fallback+media+(preview?.source==='input'?`<span class="composer-recent-source">${workEscape(sourcePreviewLabel(preview))}</span>`:'');
}
const audioMarkup=(preview,title)=>preview?.type==='audio'?`<audio class="composer-recent-player" data-composer-recent-player controls preload="none" src="${workEscape(preview.src)}" aria-label="${workEscape(composerStartText('listenResult',{title}))}"></audio>`:'';

export function renderComposerRecentWorks({ items = [], attributesFor = item => `data-work-action="choose" data-work-id="${workEscape(item.id)}"`, kind = '', icon = 'file', disabled = false } = {}) {
  const rows = composerRecentItems(items);
  if (!rows.length) return '';
  return `<section class="composer-recent" data-composer-recent="${workEscape(kind)}" aria-label="${workEscape(composerStartText('recent'))}"><h3>${workEscape(composerStartText('recent'))}</h3><div class="composer-recent-grid">${rows.map(item => {
    const title = String(item.title || item.name || workText('untitled')), preview=composerRecentPreview(item),status=previewStatus(item.previewStatus),time = stamp(item), date = time ? new Date(time).toLocaleDateString(getLocale()) : '', off = typeof disabled === 'function' ? disabled(item) : disabled;
    const safeIcon=resolveIconName(icon)==='circle-help'?/music|voice|radio/.test(kind)?'music':/image|character/.test(kind)?'image':/video|film/.test(kind)?'video':'file':icon;
    return `<div class="composer-recent-item"><button type="button" class="composer-recent-card" data-composer-recent-id="${workEscape(item.id)}" data-composer-recent-icon="${workEscape(safeIcon)}" ${attributesFor(item) || ''} aria-label="${workEscape(title)}"${off ? ' disabled' : ''}><span class="composer-recent-thumbnail" data-preview-status="${status}">${mediaMarkup(preview,status,safeIcon,title)}</span><span class="composer-recent-copy"><strong title="${workEscape(title)}">${workEscape(title)}</strong>${date ? `<time datetime="${new Date(time).toISOString()}">${workEscape(date)}</time>` : ''}</span></button>${audioMarkup(preview,title)}</div>`;
  }).join('')}</div></section>`;
}

export function updateComposerRecentPreview(root,id,preview,{status='no-result'}={}){
  if(!identifier(id)||!root)return false;
  const card=[...root.querySelectorAll('[data-composer-recent-id]')].find(row=>row.dataset.composerRecentId===id);if(!card)return false;
  const safe=composerRecentPreview({preview}),phase=preview&&!safe?'unavailable':previewStatus(status),title=card.getAttribute('aria-label')||'',thumb=card.querySelector('.composer-recent-thumbnail');
  thumb.dataset.previewStatus=phase;thumb.classList.remove('is-ready');thumb.innerHTML=mediaMarkup(safe,phase,card.dataset.composerRecentIcon||'file',title);
  const old=card.parentElement.querySelector('[data-composer-recent-player]');if(old){old.pause();old.remove();}
  card.insertAdjacentHTML('afterend',audioMarkup(safe,title));return true;
}

const bindings=new WeakMap();
export function bindComposerRecentImages(root, { signal } = {}) {
  bindings.get(root)?.();
  const win=root.ownerDocument.defaultView,seen=new WeakSet(),players=new Set();let observer,intersection,closed=false;
  const pause=media=>{try{media.pause();media.removeAttribute('src');media.load();}catch{/* Detached previews never own a generation. */}};
  const load=video=>{if(closed||!root.contains(video)||video.hasAttribute('src'))return;video.preload='metadata';video.src=video.dataset.composerRecentSrc;};
  const scan=()=>{
    for(const media of root.querySelectorAll('[data-composer-recent-video],[data-composer-recent-player]')){
      if(seen.has(media))continue;seen.add(media);players.add(media);
      if(media.matches('[data-composer-recent-video]')){if(intersection)intersection.observe(media);else load(media);}
    }
    for(const media of players)if(!root.contains(media)){intersection?.unobserve(media);pause(media);players.delete(media);}
  };
  const fallback = event => {
    if(!event.target?.matches?.('[data-composer-recent-image],[data-composer-recent-video],[data-composer-recent-player]')||!root.contains(event.target))return;
    const media=event.target,card=media.closest('.composer-recent-item')?.querySelector('.composer-recent-card'),thumb=card?.querySelector('.composer-recent-thumbnail');media.hidden=true;
    if(thumb){thumb.classList.remove('is-ready');thumb.dataset.previewStatus='unavailable';const label=thumb.querySelector('[data-composer-recent-status]');if(label)label.textContent=composerStartText('previewUnavailable');}
  };
  const ready=event=>{if(event.target?.matches?.('[data-composer-recent-image],[data-composer-recent-video]'))event.target.closest('.composer-recent-thumbnail')?.classList.add('is-ready');};
  const metadata=event=>{const video=event.target;if(video?.matches?.('[data-composer-recent-video]')&&Number.isFinite(video.duration)&&video.duration>0)try{video.currentTime=Math.min(.1,video.duration/2);}catch{/* The first decoded frame is enough. */}};
  const play=event=>{if(event.target?.matches?.('[data-composer-recent-player]'))for(const media of players)if(media!==event.target)try{media.pause();}catch{/* Keep other previews quiet. */}};
  const cleanup=()=>{if(closed)return;closed=true;observer?.disconnect();intersection?.disconnect();for(const media of players)pause(media);players.clear();root.removeEventListener('error',fallback,true);root.removeEventListener('load',ready,true);root.removeEventListener('loadeddata',ready,true);root.removeEventListener('loadedmetadata',metadata,true);root.removeEventListener('play',play,true);signal?.removeEventListener('abort',cleanup);if(bindings.get(root)===cleanup)bindings.delete(root);};
  if(signal?.aborted)return cleanup;
  if(win?.IntersectionObserver)intersection=new win.IntersectionObserver(entries=>{for(const row of entries)if(row.isIntersecting){load(row.target);intersection.unobserve(row.target);}});
  root.addEventListener('error', fallback, { capture: true, ...(signal ? { signal } : {}) });
  root.addEventListener('load',ready,true);root.addEventListener('loadeddata',ready,true);root.addEventListener('loadedmetadata',metadata,true);root.addEventListener('play',play,true);
  if(win?.MutationObserver){observer=new win.MutationObserver(scan);observer.observe(root,{childList:true,subtree:true});}
  bindings.set(root,cleanup);signal?.addEventListener('abort',cleanup,{once:true});scan();return cleanup;
}
export const bindComposerRecentThumbnails = bindComposerRecentImages;
