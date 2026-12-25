import {html} from 'lit';
import type {CharacterSession as Session,Picture} from '../../data/create-character.ts';

/** The picture as it was made, with its own backdrop. */
export const raw=(row:Picture)=>'/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file';
// Pictures that have arrived, and those that could not be lifted off their backdrop, for as long as the page lives:
// a picture seen before does not fade in again.
const here=new Set<string>(),whole=new Set<string>();

export class Pictures{
  private repaint:()=>void;
  constructor(repaint:()=>void){this.repaint=repaint}
  arrived(row?:Picture){return !!row&&here.has(row.assetId)}
  view(s:Session,row:Picture,{at,now=false}:{at?:number;now?:boolean}={}){
    const id=row.assetId,off=whole.has(id);
    return html`<img src=${off?raw(row):s.p.cutUrl(row)} alt="" draggable="false" data-at=${at??''} ?data-now=${now} ?data-in=${here.has(id)} ?data-raw=${off}
      @load=${()=>{if(!here.has(id)){here.add(id);this.repaint()}}} @error=${()=>{if(!off){whole.add(id);this.repaint()}}}>`;
  }
}
