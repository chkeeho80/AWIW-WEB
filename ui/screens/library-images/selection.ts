import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {original,batch,type Collection,type Shelves} from '../../data/library-media.ts';
import {libraryDialog} from '../../parts/library/modal.ts';
import type {FileActions} from '../../parts/library/file-actions.ts';
import type {ImageActions} from './index.ts';
import type {Desk} from './desk.ts';
import {countText} from '../../parts/library/title.ts';
import type {Picture} from './camera.ts';

export class Selection {
  private desk:Desk;
  private app:ImageActions;
  private update:()=>void;
  private menu?:{shelves:Collection[];x:number};
  private library:Shelves;
  private files:FileActions;
  private session=0;
  comparing=false;

  constructor(desk:Desk,app:ImageActions,files:FileActions,update:()=>void,library:Shelves){
    this.desk=desk;this.app=app;this.files=files;this.update=update;this.library=library;
    desk.onPick=(units,toggle)=>this.choose(units,toggle);
  }
  private get selected(){return this.desk.tiles.selected;}
  private get items(){return [...this.selected];}
  get ids(){return this.items.map(i=>this.desk.camera.data.ids[i]);}

  set(on:boolean){
    this.desk.picking=on;
    if(!on)this.selected.clear();
    this.closeMenu();
    this.refresh();
  }
  private refresh(){this.desk.schedule();this.update();}
  private choose(units:Picture[],toggle=false){
    for(const p of units){
      if(toggle&&this.selected.has(p.i)){this.selected.delete(p.i);continue;}
      if(this.selected.size>=500&&!this.selected.has(p.i)){
        this.app.toast?.(L('한 번에 500장까지 고를 수 있어요','Up to 500 pictures can be picked at once'));break;
      }
      this.selected.add(p.i);
    }
    this.set(true);
  }
  toggle(p:Picture){
    const before=this.selected.size;
    this.choose([p],true);
    const after=this.selected.size;
    if(before!==after)this.app.toast?.(after>before
      ?L(`고르기에 담았어요 · 지금 ${countText(after)}장`,`Picked · ${countText(after)} now`)
      :L('고른 것에서 뺐어요','Unpicked'));
  }
  closeMenu(){
    this.session++;
    if(!this.menu)return false;
    this.menu=undefined;this.update();return true;
  }

  private async act(action:string,target:HTMLElement){
    const desk=this.desk,c=desk.camera,ids=this.ids,items=this.items;
    if(action==='end'){this.set(false);return;}
    if(action==='clear'){this.selected.clear();this.set(true);return;}
    if(action==='lit'){this.choose(c.units.filter(p=>p.hit));return;}
    if(!ids.length)return;
    try{
      if(action==='shelf'){
        if(this.closeMenu())return;
        const stamp=this.session,x=Math.max(0,target.offsetLeft+target.offsetWidth/2-200);
        const shelves=await this.library.read();
        if(this.session===stamp){this.menu={shelves,x};this.update();}
        return;
      }
      this.closeMenu();
      if(action==='favorite'){
        const favorite=!items.every(i=>c.favorites.has(i));
        await batch({ids,action:'favorite',favorite});
        for(const i of items)if(favorite)c.favorites.add(i);else c.favorites.delete(i);
        this.refresh();
        this.app.toast?.(favorite?L(countText(ids.length)+'장을 즐겨찾기에 넣었어요',ids.length+' added to favourites'):
          L(countText(ids.length)+'장을 즐겨찾기에서 뺐어요',ids.length+' removed from favourites'));
      }else if(action==='studio'&&ids.length<=20){this.app.remember();this.app.openStudio?.({imageIds:ids,source:'gallery'});}
      else if(action==='compare'&&ids.length===2){this.comparing=true;this.update();}
      else if(action==='move'||action==='delete'){
        const {data}=c;
        this.files.open(action==='move',items.map(i=>({kind:'image',assetId:data.ids[i],file:data.files[i],
          name:data.files[i].replace(/\.[^.]+$/,''),path:data.folders[data.folder[i]]+' / '+data.files[i]})));
      }
    }catch(e){this.app.toast?.((e as Error).message,{kind:'error'});}
  }

  private async shelve(mode:'add'|'remove',title:string,id?:string){
    const ids=this.ids;
    this.closeMenu();
    if(!ids.length)return;
    try{
      const collectionId=id||await this.library.add(title);
      await batch({ids,action:'collection',collectionId,mode});
      this.app.toast?.(mode==='add'?L(`${countText(ids.length)}장을 '${title}'에 넣었어요`,`${ids.length} added to '${title}'`):
        L(`${countText(ids.length)}장을 '${title}'에서 뺐어요`,`${ids.length} removed from '${title}'`),{kind:'success'});
    }catch(e){this.app.toast?.((e as Error).message,{kind:'error'});}
  }

  private shelves(){
    const m=this.menu;
    const col=(title:string,mode:'add'|'remove')=>html`<div><h3>${title}</h3>${m?.shelves.length?m.shelves.map((s,i)=>
      html`<button style=${'--i:'+i} @click=${()=>this.shelve(mode,s.name,s.id)}>${s.name}</button>`):html`<p>${L('아직 컬렉션이 없어요','No collections yet')}</p>`}</div>`;
    return html`<div class=${m?'lt-more lt-tray-menu is-open':'lt-more lt-tray-menu'} style=${'left:'+(m?.x||0)+'px'}>
      ${m?html`${col(L('넣기','Add to'),'add')}${col(L('빼기','Remove from'),'remove')}
        <input type="text" maxlength="120" placeholder=${L('+ 새 컬렉션 쓰고 Enter — 고른 그림을 바로 넣어요','+ new collection, then Enter — the picked pictures go in')}
          autocomplete="off" spellcheck="false" @keydown=${(e:KeyboardEvent)=>{
            const name=(e.target as HTMLInputElement).value.trim();
            if(name&&e.key==='Enter'&&!e.isComposing){e.preventDefault();void this.shelve('add',name);}
          }}>`:nothing}
      </div>`;
  }

  private compare(){
    const [a,b]=this.items,{data}=this.desk.camera;
    const ratio=data.w[a]&&data.h[a]?data.w[a]/data.h[a]:1,differs=Math.abs(ratio-data.w[b]/data.h[b])>.01;
    const close=()=>{this.comparing=false;this.update();};
    const position=(input:HTMLInputElement,value:number)=>{
      const x=Math.min(100,Math.max(0,Math.round(value)));
      input.value=String(x);input.setAttribute('aria-valuetext',x+'%');
      input.parentElement!.style.setProperty('--split',x+'%');
    };
    const move=(e:PointerEvent)=>{
      const input=e.target as HTMLInputElement;
      if(e.type==='pointerdown'){e.preventDefault();input.setPointerCapture(e.pointerId);input.focus();}
      if(!input.hasPointerCapture(e.pointerId))return;
      const rect=input.getBoundingClientRect();
      position(input,100*(e.clientX-rect.left)/rect.width);
    };
    return libraryDialog('compare',L('두 그림 비교','Compare two pictures'),close,html`
      <div class="compare-space"><div class="compare-stage" style=${'--ratio:'+ratio}>
        <img src=${original(data.ids[b])} alt="" draggable="false">
        <div class="compare-left"><img src=${original(data.ids[a])} alt="" draggable="false"></div>
        <b>A</b><b>B</b><i><span>‹ ›</span></i>
        <input type="range" min="0" max="100" step="1" value="50" aria-valuetext="50%" aria-label=${L('가르는 선','Divider')}
          @input=${(e:Event)=>{const input=e.target as HTMLInputElement;position(input,input.valueAsNumber);}}
          @pointerdown=${move} @pointermove=${move}>
      </div></div>
      <footer>${[a,b].map((i,j)=>html`<div><b>${j?'B':'A'}</b><span><strong>${data.files[i]}</strong><small>${data.w[i]} × ${data.h[i]}</small></span></div>`)}</footer>`,false,
      L('가운데 선을 끌어 양쪽을 견줘 보세요','Drag the divider to compare the two')+(differs?' · '+L('두 그림의 비율이 달라요','the two have different shapes'):''));
  }

  view(lit:number){
    const n=this.selected.size,all=this.items.every(i=>this.desk.camera.favorites.has(i));
    const button=(id:string,label:string)=>html`<button type="button" data-lt-tray-do=${id} class=${id==='delete'?'is-risky':''}
      @click=${(e:MouseEvent)=>this.act(id,e.currentTarget as HTMLElement)}>${label}</button>`;
    return html`<div class=${this.desk.picking?'lt-tray is-in':'lt-tray'}>
      ${this.shelves()}
      <div class="lt-tray-row">${this.desk.picking?html`<b>${n?L(countText(n)+'장 고름',countText(n)+' picked'):L('그림을 눌러 고르세요','Click pictures to pick them')}</b>
        ${n?nothing:html`<small>${L('Shift를 누른 채 끌면 한꺼번에 골라요','Hold Shift and drag to pick an area')}</small>`}
        ${lit?button('lit',L('비춘 '+countText(lit)+'장 전부','All '+countText(lit)+' lit')):nothing}
        ${n?html`<i></i>${button('favorite',all?L('즐겨찾기 빼기','Unfavourite'):L('즐겨찾기','Favourite'))}${button('shelf',L('컬렉션','Collection'))}
          ${n===2?button('compare',L('비교','Compare')):nothing}${n<=20&&this.app.openStudio?button('studio',L('스튜디오로','To Studio')):nothing}
          <i></i>${button('move',L('옮기기…','Move…'))}${button('delete',L('지우기…','Delete…'))}<i></i>${button('clear',L('비우기','Clear'))}`:nothing}
        <button type="button" class="lt-tray-end" data-lt-tray-do="end" title=${L('고르기 끝내기 (Esc)','Stop picking (Esc)')}
          aria-label=${L('고르기 끝내기','Stop picking')} @click=${()=>this.set(false)}>×</button>`:nothing}</div></div>
      ${this.comparing?this.compare():nothing}`;
  }
}
