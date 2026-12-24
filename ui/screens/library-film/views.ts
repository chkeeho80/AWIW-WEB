import {symbol} from '../../parts/library/icon.ts';
import {html,nothing,svg,type TemplateResult} from 'lit';
import {getLocale,t} from '../../../shared/i18n.js';
import '../../../shared/locales/director-canvas.js';
import {tr,source,type FilmItem,type Board,type Take} from '../../data/library-film.ts';
import {groups,keyOf,tries,SECTIONS,ORDERS,type Order} from './works.ts';

const SVG = (d:TemplateResult) => html`<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ARROW = SVG(svg`<path d="M7 17 17 7M8 7h9v9"/>`), PLAY = SVG(svg`<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>`);
const LEFT = SVG(svg`<path d="m15 18-6-6 6-6"/>`), RIGHT = SVG(svg`<path d="m9 18 6-6-6-6"/>`);
export const SOUND_ON = SVG(svg`<path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>`), SOUND_OFF = SVG(svg`<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>`);
export const clock = (seconds?:number) => { const whole = Math.max(0, Math.round(Number(seconds) || 0)); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`; };
  const day = (value:string) => { const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; try { return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { month: 'long', day: 'numeric' }).format(date); } catch { return date.toLocaleDateString(); } };

/** English says one thing and two things; `<key>_1` holds the words for one. */
const many=(key:string,n:number)=>n===1?key+'_1':key;
export function counted(key:string,n:number){
  const [before,after]=tr(many(key,n),{n:'|'}).split('|');
  return html`${before}<b>${n}</b>${after}`;
}
export function facts(board:Board){
  const kinds=board.kinds||{};
  const first=kinds.film?[tr('fact_film')]:[];
  const rest=['cut','person','place','prop','picture','sound'].filter(k=>kinds[k]).map(k=>counted('fact_'+k,kinds[k]));
  return [day(board.createdAt),...[...first,...rest].slice(0,3)].filter(Boolean).map((v,i)=>html`${i?html`<i>·</i>`:nothing}${v}`);
}
export const sortOptions=(order:Order)=>Object.keys(ORDERS).map(k=>html`<button type="button" data-lc-order=${k} aria-pressed=${k===order}>${tr('order_'+k)}</button>`);
export const states=(b:Board,take:Take)=>(['used','discarded'] as const).map(k=>html`<button type="button" data-lc-state=${k} aria-pressed=${k===take}>${tr(k)} <b>${b[k]}</b></button>`);
export function wall(boards:Board[],current:Board|undefined,q:string,sections:Record<string,number>,fallback:string){
  const rows=boards.filter(b=>(b.name||'').toLowerCase().includes(q.trim().toLowerCase()));
  const others=SECTIONS.filter(([key])=>sections[key]>0);
  return html`<div class="lc-wall">${rows.length?rows.map((row,index)=>{
    const pic=row.cover&&source(row.cover,row.id).thumb,k=row.kinds||{};
    const what=k.film?html`<em>${tr('poster_film')}</em>`:k.cut?tr(many('fact_cut',k.cut),{n:k.cut}):k.picture?tr(many('fact_picture',k.picture),{n:k.picture}):k.person?tr(many('fact_person',k.person),{n:k.person}):tr(many('things',row.used),{n:row.used});
    return html`<button type="button" class="lc-poster${row===current?' is-current':''}" data-lc-canvas=${row.id} style="--i:${Math.min(index,40)}">
      <span class="lc-poster-pic">${pic?html`<img src=${pic} alt="" loading="lazy" draggable="false">`:html`<i class="lc-mark">${symbol(fallback)}</i>`}</span>
      <strong>${row.name||tr('untitled')}</strong><small>${day(row.createdAt)}<i>·</i>${what}</small></button>`;
  }):quiet(tr('none'))}</div>${others.length?html`<div class="lc-other"><span>${tr('other')}</span>${others.map(([k,v])=>html`<button type="button" data-lc-section=${k}>${tr(v)} <b>${sections[k]}</b></button>`)}</div>`:nothing}`;
}
export type Locate=(i:FilmItem)=>ReturnType<typeof source>;
const quiet=(msg:string)=>html`<p class="lc-quiet">${msg}</p>`;
const caption=(item:FilmItem)=>item.title||item.name||tr('unnamed');
const alsoIn=(item:FilmItem)=>item.alsoIn?.length?t('directorCanvas.pickerAlsoIn',{names:item.alsoIn.map(one=>one.name||tr('unnamed')).join(', ')}):'';
function brick(item:FilmItem,locate:Locate,music:string,picked?:Set<string>){
  const key=keyOf(item);
  const {thumb,file}=locate(item),video=item.media==='video';
  const still=item.media==='audio'?html`<span class="lc-note-mark">${symbol(music)}</span>`:
    !thumb&&file&&video?html`<video src="${file}#t=0.5" muted preload="metadata" playsinline tabindex="-1"></video>`:
    thumb||file?html`<img src=${thumb||file} alt="" loading="lazy" draggable="false">`:nothing;
  return html`<button type="button" class="lc-brick is-${item.kind||'picture'}${video?' is-video':''}" data-lc-open=${key} aria-pressed=${picked?picked.has(key):nothing} title=${alsoIn(item)||nothing}>${still}${video&&item.seconds?html`<em>${clock(item.seconds)}</em>`:nothing}${item.title?html`<span>${caption(item)}</span>`:nothing}</button>`;
}
export function bricks(items:FilmItem[]|undefined,error:string,locate:Locate,music:string,total?:number,picked?:Set<string>){
  if(error||!items)return quiet(error||tr('loading'));
  if(total!==undefined)return html`<div class="lc-bricks${picked?' is-picking':''}">${items.map(row=>brick(row,locate,music,picked))}</div>${items.length<total?html`<p class="lc-more"><button type="button" data-lc-more>${tr('more')} · ${items.length} / ${total}</button></p>`:nothing}`;
  return !items.length?quiet(tr('none')):groups(items).map(({kind,rows},i)=>html`<section class="lc-kind" style="--i:${i}"><h3>${tr('kind_'+kind)} <b>${rows.length}</b></h3><div class="lc-bricks is-${kind}">${rows.map(row=>brick(row,locate,music))}</div></section>`);
}
/** Choosing what to delete from a section. */
export function picking(items:FilmItem[]|undefined,picked?:Set<string>){
  if(!items?.length)return nothing;
  const word=(what:string,label:string)=>html`<button type="button" class="lc-word" data-lc-pick=${what}>${label}</button>`;
  if(!picked)return word('start',tr('pick'));
  return html`<span class="lc-picked" role="status">${picked.size?tr('pickedMany',{n:picked.size}):tr('pickSay')}</span>
    ${picked.size?word('delete',tr('pickDelete')):nothing}${word('all',tr('pickAll'))}${word('stop',tr('pickStop'))}`;
}
/** The tries of a canvas, folded: one tile for each card, opened where it stands. */
export function folded(items:FilmItem[]|undefined,error:string,open:string|null,locate:Locate,music:string){
  if(error||!items?.length)return quiet(error||tr(items?'none':'loading'));
  const cards=tries(items),named=(row:typeof cards[number])=>row.title||tr(row.key?'unnamed':'kind_take'),one=cards.find(row=>row.key===open);
  if(one)return html`<button type="button" class="lc-word" data-lc-fold>${LEFT} ${tr('foldBack')}</button>
    <section class="lc-kind" style="--i:0"><h3>${named(one)} <b>${one.rows.length}</b></h3><div class="lc-bricks">${one.rows.map(row=>brick(row,locate,music))}</div></section>`;
  return html`<p class="lc-layer-say">${tr('foldSay')}</p><div class="lc-wall">${cards.map((row,index)=>{
    const seen=row.rows.find(item=>item.media!=='audio'),got=seen&&locate(seen),pic=got&&(got.thumb||(seen?.media==='video'?'':got.file));
    return html`<button type="button" class="lc-poster" data-lc-fold=${row.key||'none'} style="--i:${Math.min(index,40)}">
      <span class="lc-poster-pic">${pic?html`<img src=${pic} alt="" loading="lazy" draggable="false">`:html`<i class="lc-mark">${symbol(music)}</i>`}</span>
      <strong>${named(row)}</strong><small>${tr(many('things',row.rows.length),{n:row.rows.length})}</small></button>`;
  })}</div>`;
}
export function large(list:FilmItem[],at:number,from:Locate,icon:(name:string)=>TemplateResult){
  if(!list[at])return nothing;
    const item = list[at], got = from(item), media = item.media === 'video' ? html`<video src="${(got.file)}" controls autoplay loop playsinline>
      </video>` : item.media === 'audio' ? html`<div class="lc-view-sound">${icon('music')}<audio src="${(got.file)}" controls autoplay>
      </audio>
      </div>` : html`<img src="${(got.file || got.thumb || '')}" alt="">`;
    const where = item.assetId ? html`<a href="#assets/${item.media === 'video' ? 'videos' : item.media === 'audio' ? 'music' : 'images'}?asset=${encodeURIComponent(item.assetId)}">${(tr('openAsset'))}</a>` : '', kind = item.role ? tr('role_' + item.role) : item.kind ? tr('kind_' + item.kind) : '';
    return html`<div class="lc-view-top">
      <div>
      <strong>${caption(item)}</strong>
      <span>${([kind, list.length > 1 ? `${at + 1} / ${list.length}` : '', alsoIn(item)].filter(Boolean).join(' · '))}</span>
      </div>${where}<button type="button" data-lc-close>${(tr('close'))} ${icon('x')}</button>
      </div>
      <div class="lc-view-stage">
      <button type="button" class="lc-view-nav" data-lc-step="-1" aria-label="${(tr('previous'))}" ?hidden=${list.length<2}>${LEFT}</button>
      <div class="lc-view-media">${media}</div>
      <button type="button" class="lc-view-nav" data-lc-step="1" aria-label="${(tr('next'))}" ?hidden=${list.length<2}>${RIGHT}</button>
      </div>`;
}
