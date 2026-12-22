import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {createShelf} from '../../data/library-media.ts';
import {pickAll,filterInfo,dropCollection,type Medium,type PickState} from '../../data/library-tracks.ts';
import {countText} from './title.ts';
const FORMATS = { video: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'], audio: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus'] };
// The same choosing screen serves the videos and the sounds; only the words and the kind asked for differ.
const WORDS = {
  video: { all: ['전체 영상', 'All videos'], missing: ['파일이 없어진 영상', 'Files gone'], none: ['아직 컬렉션이 없어요. 영상을 모아 두는 이름표예요.', 'No collections yet. A collection is a name to gather videos under.'], stay: ['안에 든 영상은 그대로 있어요.', 'Its videos stay.'], where: ['라이브러리 · 영상', 'Library · Videos'] },
  audio: { all: ['전체 소리', 'All sounds'], missing: ['파일이 없어진 소리', 'Files gone'], none: ['아직 컬렉션이 없어요. 소리를 모아 두는 이름표예요.', 'No collections yet. A collection is a name to gather sounds under.'], stay: ['안에 든 소리는 그대로 있어요.', 'Its sounds stay.'], where: ['라이브러리 · 음악·음성', 'Library · Music & voice'] }
} as const;

export class Filters{
  current=pickAll();
  shown=false;
  private data?:Awaited<ReturnType<typeof filterInfo>>;
  private asking='';private making=false;private busy=false;private error='';
  private reading?:AbortController;
  private media:Medium;
  private update:()=>void;private change:()=>void;
  constructor(media:Medium,life:AbortSignal,update:()=>void,change:()=>void){
    this.media=media;this.update=update;this.change=change;
    life.addEventListener('abort',()=>this.close(),{once:true});
  }
  get label(){
    const p=this.current;
    return [p.view==='favorite'?L('즐겨찾기','Favourites'):p.view==='missing'?L(...WORDS[this.media].missing):p.label,
      p.format.toUpperCase(),p.sort==='oldest'?L('오래된 것부터','oldest first'):''].filter(Boolean).join(' · ');
  }
  open(){this.shown=true;this.data=undefined;this.making=false;this.asking='';void this.read();}
  close=()=>{this.reading?.abort();this.shown=false;this.update();};
  escape(){
    if(!this.making&&!this.asking)return this.close();
    this.making=false;this.asking='';this.update();
  }
  choose(p=pickAll()){this.current=p;this.close();this.change();}
  private async read(){
    this.reading?.abort();const {signal}=this.reading=new AbortController();
    this.error='';this.update();
    try{const next=await filterInfo(this.media,signal);if(!signal.aborted)this.data=next;}
    catch(e){if(!signal.aborted)this.error=(e as Error).message;}
    if(!signal.aborted)this.update();
  }
  private async save(name:string,id=''){
    if(this.busy||!this.shown||!(id||name))return;
    this.busy=true;this.update();const session=this.reading;
    try{
      if(id)await dropCollection(id);else await createShelf(name);
      if(session!==this.reading)return;
      this.making=false;this.asking='';
      if(id&&id===this.current.collectionId)this.choose({...this.current,...pickAll(),format:this.current.format,sort:this.current.sort});
      else if(this.shown)await this.read();
    }catch(e){this.error=(e as Error).message;}
    finally{this.busy=false;this.update();}
  }
  private columns(){
    const d=this.data,w=WORDS[this.media],p=this.current;
    if(!d)return html`<p class="lr-fo-note">${this.error||L('읽는 중…','Reading…')}</p>`;
    const line=(view:string,label:unknown,count?:number,fields:Partial<PickState>={},disabled=false)=>{
      const next=view==='sort'?{...p,...fields}:{...pickAll(),format:p.format,sort:p.sort,view,...fields};
      const active=view==='sort'?p.sort===next.sort:p.view===view&&p.sourceId===next.sourceId&&p.folder===next.folder&&p.collectionId===next.collectionId;
      return html`<button type="button" class=${'lr-pk'+(active?' is-now':'')} data-lr-pk=${view} ?disabled=${disabled&&!active} @click=${()=>this.choose(next)}><span>${label}</span>${count===undefined?nothing:html`<em>${countText(count)}</em>`}</button>`;
    };
    const names=new Set<string>(),same=new Set<string>();
    for(const f of d.folders){if(names.has(f.name))same.add(f.name);names.add(f.name);}
    return html`<section><h4>${L('보기','Show')}</h4>
      ${line('all',L(...w.all),d.total)}${line('favorite',L('즐겨찾기','Favourites'),d.favorite,{},!d.favorite)}
      ${d.missing||p.view==='missing'?line('missing',L(...w.missing),d.missing):nothing}</section>
      <section><h4>${L('폴더','Folder')}</h4><div class="lr-pk-scroll">
        ${d.folders.length?d.folders.map(f=>line('folder',html`${f.name}${same.has(f.name)?html`<small>${f.source}</small>`:nothing}`,f.count,{sourceId:f.sourceId,folder:f.folder,label:f.name})):html`<p class="lr-pk-none">${L('등록한 폴더가 없어요','No folders yet')}</p>`}</div></section>
      <section><h4>${L('컬렉션','Collection')}</h4><div class="lr-pk-scroll">
      ${d.collections.length?d.collections.map(c=>this.asking===c.id?
        html`<div class="lr-pk-ask"><p>${L("'"+c.name+"' 컬렉션을 지울까요? "+w.stay[0],"Remove the collection '"+c.name+"'? "+w.stay[1])}</p>
          <button class="is-risky" ?disabled=${this.busy} @click=${()=>this.save('',c.id)}>${L('지우기','Remove')}</button>
          <button @click=${()=>{this.asking='';this.update();}}>${L('그만두기','Keep')}</button></div>`:
        html`<div class="lr-pk-row">${line('collection',c.name,c.count,{collectionId:c.id,label:c.name})}
          <button class="lr-pk-drop" aria-label=${L('컬렉션 지우기','Remove collection')} @click=${()=>{this.asking=c.id;this.update();}}>${L('지우기','Remove')}</button></div>`):
        html`<p class="lr-pk-none">${L(...w.none)}</p>`}</div>
      ${this.making?html`<form class="lr-pk-new" @submit=${(e:SubmitEvent)=>{e.preventDefault();void this.save(String(new FormData(e.target as HTMLFormElement).get('name')||'').trim());}}>
        <input name="name" autocomplete="off" maxlength="80" placeholder=${L('컬렉션 이름','Collection name')}><button ?disabled=${this.busy}>${L('만들기','Create')}</button></form>`:
        html`<button class="lr-pk-add" @click=${(e:Event)=>{const box=(e.target as HTMLElement).parentElement;this.making=true;this.update();queueMicrotask(()=>box?.querySelector('input')?.focus());}}>+ ${L('새 컬렉션','New collection')}</button>`}
      ${this.error}</section>
      <section><h4>${L('순서','Order')}</h4>
        ${line('sort',L('최신부터','Newest first'),undefined,{sort:'recent'})}${line('sort',L('오래된 것부터','Oldest first'),undefined,{sort:'oldest'})}
        <h4 class="is-next">${L('파일 형식','File type')}</h4><div class="lr-pk-words">${['',...FORMATS[this.media]].map(f=>html`<button class=${p.format===f?'is-now':''} @click=${()=>this.choose({...p,format:f})}>${f.toUpperCase()||L('전체','All')}</button>`)}</div></section>`;
  }
  view(){
    return html`<div class=${'lr-folders lr-pick'+(this.shown?' is-on':'')} ?inert=${!this.shown} @click=${(e:Event)=>{if(e.target===e.currentTarget)this.close();}}>
      <div class="lr-pk-in"><header><small>${L(...WORDS[this.media].where)}</small><h2>${L('무엇을 볼까요','What to show')}</h2></header>
      <div class="lr-pk-cols">${this.columns()}</div></div>
      <button class="lr-big-close" data-lr-pk="close" aria-label=${L('닫기','Close')} @click=${this.close}>✕</button></div>`;
  }
}
