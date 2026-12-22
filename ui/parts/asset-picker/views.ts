import {soundLabel} from '../../data/library-tracks.ts';
import {html,nothing,type TemplateResult} from 'lit';
import {safeThumb,type Asset,type Rail,type Scope,type Branch} from '../../data/asset-picker.ts';

export type Text=(key:string,values?:Record<string,unknown>)=>string;
export type SymbolImage=(key:string)=>TemplateResult;
/** A sound goes by its song title, the same name the Library shows. Pictures and videos go by their file. */
export const nameOf=(item:Asset)=>item.film?.title||item.mediaType==='audio'&&soundLabel(item)||item.file||item.name||item.id;
  const localDay = (date:Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const dayOf = (value?:string) => { const date = new Date(value || 0); return value && Number.isFinite(date.getTime()) ? localDay(date) : ''; };
function dayLabel(day:string,tr:Text){
    if (!day) return tr('dayUnknown'); const today = new Date(), at = new Date(day + 'T00:00:00'), diff = Math.round((new Date(localDay(today) + 'T00:00:00').getTime() - at.getTime()) / 86400000);
    const shown = at.toLocaleDateString(document.documentElement.lang || undefined, { month: 'long', day: 'numeric', ...(at.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
    return diff === 0 ? tr('today') + ' · ' + shown : diff === 1 ? tr('yesterday') + ' · ' + shown : shown;
}
  const sameScope = (a:Scope, b:Scope) => a.kind === b.kind && (a.sourceId || '') === (b.sourceId || '') && (a.folder || '') === (b.folder || '') && (a.family || '') === (b.family || '') && (a.characterId || '') === (b.characterId || '') && (a.value || '') === (b.value || '');
/** What kind of thing it is in its film, which film, and the others that use it too. */
export function filmLines({film}:Asset,tr:Text,films:Rail['films'],here:string){
  if(!film)return [];
  return [[tr('filmKind_'+film.kind),film.id===here?tr('filmHere'):films?.find(row=>row.id===film.id)?.name].filter(Boolean).join(' · '),...(film.also.length?[tr('filmAlso',{names:film.also.join(', ')})]:[])];
}

export function navigation(tr:Text,scope:Scope,rail:Rail,tree:Branch[],expanded:Set<string>,recent:number,here:string){
  function row(target:Scope,label:string,amount:number|undefined,mark:string,depth=0,toggle:unknown=nothing){
    return html`<div class="ies-row-wrap" style="--ies-depth:${depth}">${toggle}<button type="button"
      class="ies-row${sameScope(scope,target)?' is-on':''}" data-ies-scope=${JSON.stringify(target)}>
      <span class="ies-mark is-${mark}"></span><span class="ies-row-label" title=${label}>${label}</span>
      ${amount===undefined?nothing:html`<small>${Number(amount||0).toLocaleString()}</small>`}</button></div>`;
  }
  function branch(node:Branch,depth:number):TemplateResult{
    const key=JSON.stringify([node.sourceId,node.path]),open=expanded.has(key);
    const caret=node.children.length?html`<button type="button" class="ies-caret" data-ies-expand=${key}
      aria-expanded=${open} aria-label=${tr(open?'collapse':'expand')}>${open?'▾':'▸'}</button>`:html`<span class="ies-caret"></span>`;
    return html`${row({kind:'folder',sourceId:node.sourceId,folder:node.path,label:node.name},node.name,node.count,'folder',depth,caret)}
      ${open?node.children.map(c=>branch(c,depth+1)):nothing}`;
  }
  const films=[...rail.films||[]].sort((a,b)=>Number(b.id===here)-Number(a.id===here));
  const models=rail.families?.filter(r=>r.count>0&&r.value!=='OTHER');
  return html`<section><h4>${tr('quick')}</h4>
      ${row({kind:'all'},tr('all'),rail.total,'all')}
      ${row({kind:'favorite'},tr('favorites'),rail.favorites,'star')}
      ${row({kind:'recent'},tr('recent'),recent,'recent')}</section>
    ${rail.sounds?.some(s=>s.count)?html`<section><h4>${tr('sounds')}</h4>${rail.sounds.filter(s=>s.count).map(s=>
      row({kind:'sound',value:s.value,label:tr('sound_'+s.value)},tr('sound_'+s.value),s.count,'all'))}</section>`:nothing}
    ${films.length?html`<section><h4>${tr('films')}</h4>${row({kind:'film',label:tr('filmsAll')},tr('filmsAll'),undefined,'all')}${films.map(f=>{
      const label=f.id===here?tr('filmHere'):f.name||f.id;return row({kind:'film',value:f.id,label},label,f.used,'folder');})}</section>`:nothing}
    ${rail.origins?.length?html`<section><h4>${tr('origins')}</h4>${rail.origins.map(o=>
      row({kind:'origin',value:o.value,label:tr('origin_'+o.value)},tr('origin_'+o.value),o.count,'folder'))}</section>`:nothing}
    ${rail.characters?.length?html`<section><h4>${tr('characters')}</h4>${rail.characters.map(p=>
      row({kind:'character',characterId:p.id,label:p.name},p.name,p.ids.length,'person'))}</section>`:nothing}
    ${tree.length?html`<section><h4>${tr('folders')}</h4>${tree.map(n=>branch(n,0))}</section>`:nothing}
    ${models?.length?html`<section><h4>${tr('models')}</h4>${models.map(m=>
      row({kind:'model',family:m.value,label:m.label},m.label,m.count,'model'))}</section>`:nothing}`;
}
export function crumbs(tr:Text,s:Scope,tree:Branch[]){
  if(s.kind!=='folder')return html`<span>${tr('all')}</span>${s.kind==='all'?nothing:html` › <b>${s.kind==='favorite'?tr('favorites'):s.kind==='recent'?tr('recent'):s.label}</b>`}`;
  const root=tree.find(n=>n.sourceId===s.sourceId);
  const sep=s.folder?.includes('\\')?'\\':'/',parts=(s.folder||'').split(sep).filter(Boolean);
  const step=(target:Scope,label:string)=>html`<button type="button" data-ies-scope=${JSON.stringify(target)}>${label}</button>`;
  return html`${step({kind:'all'},tr('all'))} › ${step({...s,folder:'',label:root?.name},root?.name||'')}
    ${parts.map((label,i)=>html` › ${i===parts.length-1?html`<b>${label}</b>`:step({...s,folder:parts.slice(0,i+1).join(sep),label},label)}`)}`;
}
export function timeline(tr:Text,items:Asset[],mode:string,tile:(item:Asset)=>TemplateResult){
  const groups:{day:string;rows:Asset[]}[]=[];
  for(const item of items){
    const day=mode||dayOf(item.modified);
    if(groups.at(-1)?.day!==day)groups.push({day,rows:[]});
    groups.at(-1)!.rows.push(item);
  }
  return groups.map(g=>html`${mode?nothing:html`<p class="ies-day">${dayLabel(g.day,tr)}</p>`}<div class="ies-tiles">${g.rows.map(tile)}</div>`);
}
export function detail(tr:Text,item:Asset|undefined,icon:SymbolImage,mark:string,lines:string[]){
  if(!item)return html`<div class="ies-detail-empty">${icon(mark)}<p>${tr('pickHint')}</p></div>`;
    const name = nameOf(item), large = item.mediaType === 'image' && typeof item.previewUrl === 'string' && /^\/api\/gallery\/images\/[\w-]+\/file$/.test(item.previewUrl) ? item.previewUrl : safeThumb(item.thumbnailUrl);
    const when = item.modified ? new Date(item.modified).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const facts = [[tr('detailFolder'), [item.sourceName, item.folder].filter(Boolean).join(' › ')], [tr('detailDate'), when], [tr('detailSize'), [item.width && item.height ? `${item.width} × ${item.height}` : '', String(item.format || '').toUpperCase()].filter(Boolean).join(' · ')], [tr('detailModel'), item.summary?.baseModel || item.summary?.modelName || '']].filter(([, value]) => value);
  return html`<div class="ies-detail-image">${large?html`<img src=${large} alt="">`:icon('image')}</div>
    <h3 title=${name}>${name}</h3>${lines.map(line=>html`<p class="ies-line">${line}</p>`)}<dl>${facts.map(([key,value])=>html`<dt>${key}</dt><dd>${value}</dd>`)}</dl>
    ${item.film&&!item.film.assetId?nothing:html`<div class="ies-detail-tools"><button type="button" class="button" data-ies-action="favorite">${tr(item.favorite?'favoriteRemove':'favoriteAdd')}</button></div>`}`;
}
