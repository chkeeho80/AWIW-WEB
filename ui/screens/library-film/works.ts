import { keepChoice } from '../../../shared/app-choices.js';
import type {Board,Work,FilmItem} from '../../data/library-film.ts';

const KINDS = ['film', 'cut', 'person', 'place', 'prop', 'picture', 'sound', 'take'];
export const ORDERS = { created: (a:Board, b:Board) => String(b.createdAt).localeCompare(String(a.createdAt)), updated: (a:Board, b:Board) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  name: (a:Board, b:Board) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }), most: (a:Board, b:Board) => b.used - a.used || String(b.createdAt).localeCompare(String(a.createdAt)) };
const ORDER_KEY = 'awiw.library-canvas.order';
const cutNumber = (title?:string) => { const found = /(?:^|[^A-Za-z])C(\d+)|^(\d{1,2})\s/.exec(String(title || '')); return found ? Number(found[1] ?? found[2]) : Infinity; };
const setAside = (title?:string) => /^\s*\((?:보류|held|hold)\)/i.test(String(title || ''));
export const cutLabel = (title?:string) => { const found = /(?:^|[^A-Za-z])(C\d+[a-z]?)/i.exec(String(title || '')); return found ? found[1] : ''; };
export const plainName = (title?:string) => String(title || '').replace(/^(?:장소|옷|소품|Place|Clothes|Prop)\s*·\s*/i, '');
export const keyOf = (item:FilmItem) => item.nodeId ? item.nodeId + (item.part ? '/' + item.part : '') : item.assetId || `${item.promptId}:${item.index}`;
export type Order=keyof typeof ORDERS;
export function order(next?:Order):Order{
  try{
    if(next)keepChoice(localStorage,ORDER_KEY,next);
    const key=next||localStorage.getItem(ORDER_KEY);
    if(key&&Object.hasOwn(ORDERS,key))return key as Order;
  }catch{ /* Browsing still works without storage. */ }
  return next||'created';
}
const numbered=(items:FilmItem[])=>items.sort((a,b)=>cutNumber(a.title)-cutNumber(b.title));
export function groups(items:FilmItem[]){
  return KINDS.map(kind=>{
    const rows=items.filter(i=>i.kind===kind);
    return {kind,rows:kind==='cut'?numbered(rows):rows};
  }).filter(g=>g.rows.length);
}
/** The tries folded by the card they were made for, the card with the most first; what no card is known for stands last. */
const ofCard=(title='')=>title.replace(/ · (?:이전|earlier) \d+$/,''); // (as the canvas names the earlier takes it sets beside a card)
export function tries(items:FilmItem[]){
  const cards=new Map<string,FilmItem[]>();
  for(const item of items){
    const key=item.part&&item.nodeId||(item.title?'t:'+ofCard(item.title):item.nodeId)||'';
    cards.set(key,[...cards.get(key)||[],item]);
  }
  return [...cards].map(([key,rows])=>({key,title:ofCard(rows.find(row=>row.title)?.title),rows}))
    .sort((a,b)=>Number(!a.key)-Number(!b.key)||b.rows.length-a.rows.length);
}
export function plan(one?:Work){
  const items=one?.items??[],screen=one?.screening;
  const byNode=new Map(items.filter(i=>i.nodeId&&!i.part).map(i=>[i.nodeId,i]));
  const joined=screen?.film&&byNode.get(screen.film.nodeId);
  const film=joined?.media==='video'?joined:undefined;
  // (A cut that is no longer on the canvas keeps its time in the film.)
  let cuts=joined?(screen?.film?.parts??[]).map((id,at)=>({item:byNode.get(id),used:screen?.film?.seconds?.[at]})):[];
  if(!cuts.some(cut=>cut.item?.media==='video'))cuts=numbered(items.filter(i=>i.kind==='cut'&&i.media==='video'&&!setAside(i.title))).map(item=>({item,used:0}));
  function ingredients(item:FilmItem){
    const made:FilmItem[]=[];
    for(const row of item.nodeId&&screen?.made?.[item.nodeId]||[]){
      const source=byNode.get(row.nodeId);
      if(source)made.push({...source,role:row.role});
      else if(row.role==='person')made.push({...row,media:'image'});
      if(made.length===5)break;
    }
    return made;
  }
  const starts:number[]=[];
  let total=0;
  const parts=cuts.flatMap(({item,used})=>{
    const seconds=used||Number(item?.seconds)||5,start=total;
    total+=seconds;
    if(item?.media!=='video')return [];
    starts.push(start);
    return [{item,seconds,made:ingredients(item)}];
  });
  const stills=items.filter(i=>i.media==='image'&&['picture','place','prop','person'].includes(i.kind||''));
  return {film,parts,stills,starts,total,mode:film?'film':parts.length?'cuts':'stills'};
}
