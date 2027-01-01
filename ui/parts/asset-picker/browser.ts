import { keepChoice } from '../../../shared/app-choices.js';
import {LitElement,html,nothing} from 'lit';
import {base} from '../base.ts';
import {catalogue,folderTree,recent,safeThumb,supportedAsset,type Branch,type Media,type Rail,type Asset,type Scope} from '../../data/asset-picker.ts';
import {crumbs,detail,filmLines,nameOf,navigation,timeline,type Text,type SymbolImage} from './views.ts';
import {styles} from './styles.ts';

const sizes={s:8,m:6,l:4};
const flows=['all','present','absent'];
const sizeKey='awiw.assetPicker.size';
type Size=keyof typeof sizes;
type Setup={
  /** With several kinds, the window switches between them; `here` is the open film when films are offered. */
  media:Media;medias?:Media[];here:string;multiple:boolean;flow?:string;tr:Text;icon:SymbolImage;
  catalogue:(media:Media)=>ReturnType<typeof catalogue>;
  use:(items:Asset[])=>Promise<string>;close:()=>void;
};
export class AssetBrowser extends LitElement{
  static styles=[base,styles];
  setup!:Setup;
  busy=false;
  choosing=false;
  private query?:AbortController;
  private data!:ReturnType<typeof catalogue>;
  private shelf?:AbortController;
  private timer=0;
  private frame=0;
  private q='';
  private sort='recent';
  private flow='all';
  private size:Size='m';
  private nav:Rail={};
  private tree:Branch[]=[];
  private scope:Scope={kind:'all'};
  private expanded=new Set<string>();
  private picks=new Map<string,Asset>();
  private items:Asset[]=[];
  private selected='';
  private next=0;
  private total=0;
  private loading=false;
  private error='';
  private recents=0;
  get isOpen(){return this.isConnected&&this.dialog.open;}
  private get dialog(){return this.renderRoot.querySelector('dialog')!;}
  private get grid(){return this.renderRoot.querySelector<HTMLElement>('[data-ies-list]')!;}
  private get current(){return this.items.find(i=>i.id===this.selected);}
  private get mark(){return this.setup.media==='audio'?'music':this.setup.media;}

  protected firstUpdated(){
    const {media,flow}=this.setup;
    if(media==='image'&&flow&&flows.includes(flow))this.flow=flow;
    try{
      const size=localStorage.getItem(sizeKey);
      if(size&&Object.hasOwn(sizes,size))this.size=size as Size;
    }catch{/* Storage is optional. */}
    this.dialog.showModal();
    this.dialog.querySelector('input')?.focus();
    this.open(media);
  }
  /** Shows one kind of thing from the start. */
  private open(media:Media){
    this.shelf?.abort();
    const {signal}=this.shelf=new AbortController();
    this.setup.media=media;
    this.data=this.setup.catalogue(media);
    this.nav={};this.tree=[];this.scope={kind:'all'};this.flow=media==='image'?this.flow:'all';
    this.recents=recent(media).length;
    void this.load();
    void this.data.rail(signal,this.setup.tr('unnamed')).then(nav=>{
      if(signal.aborted)return;
      this.navigation(nav);
      this.requestUpdate();
    });
  }
  disconnectedCallback(){
    this.shelf?.abort();
    this.query?.abort();
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    if(this.renderRoot)this.renderRoot.querySelector('dialog')?.close();
    super.disconnectedCallback();
  }
  private navigation(update:Rail){
    Object.assign(this.nav,update);
    if(this.nav.sources&&this.nav.folders&&(update.sources||update.folders))this.tree=folderTree(this.nav,document.documentElement.lang);
  }
  private async load(append=false){
    clearTimeout(this.timer);
    this.query?.abort();
    this.query=new AbortController();
    const {signal}=this.query;
    if(!append){
      this.next=0;
      this.items=[];
      this.selected='';
      this.grid.scrollTop=0;
    }
    this.loading=true;
    this.error='';
    this.requestUpdate();
    try{
      const page=await this.data.page(this.scope,this.q,this.flow,this.sort,this.next,this.nav,signal,this.setup.tr('loadFailed'));
      if(signal.aborted)return;
      this.navigation(page.counts);
      this.next=page.next;
      this.total=page.total;
      this.items=append?[...new Map([...this.items,...page.items].map(i=>[i.id,i])).values()]:page.items;
      if(!this.selected)this.selected=this.items[0]?.id||'';
    }catch(e){
      if(signal.aborted)return;
      this.error=e instanceof Error?e.message:this.setup.tr('loadFailed');
      if(!append)this.total=0;
    }finally{
      if(!signal.aborted){this.loading=false;this.requestUpdate();}
    }
  }
  protected updated(){
    cancelAnimationFrame(this.frame);
    if(this.next&&!this.error&&!this.loading)this.frame=requestAnimationFrame(()=>this.more());
  }
  private more(){
    if(!this.next||this.busy||this.loading||this.error)return;
    const list=this.grid;
    if(list.clientHeight&&list.scrollTop+list.clientHeight>=list.scrollHeight-400)void this.load(true);
  }
  private search(e:Event){
    if(this.busy)return;
    this.q=(e.target as HTMLInputElement).value;
    clearTimeout(this.timer);
    this.query?.abort();
    this.loading=true;
    this.error='';
    this.requestUpdate();
    this.timer=window.setTimeout(()=>void this.load(),180);
  }
  private async use(rows:Asset[]){
    if(this.busy||!rows.length)return;
    this.error='';
    this.error=await this.setup.use(rows);
    if(this.isConnected)this.requestUpdate();
  }
  private pick(item?:Asset){
    if(this.busy||!supportedAsset(item,this.setup.media))return;
    if(!this.setup.multiple)return void this.use([item]);
    if(this.picks.has(item.id))this.picks.delete(item.id);
    else this.picks.set(item.id,item);
    this.selected=item.id;
    this.requestUpdate();
  }
  private changing=new Set<string>();
  private async favorite(){
    const item=this.current;
    if(!item||this.changing.has(item.id))return;
    this.changing.add(item.id);
    const next=!item.favorite;
    try{
      await this.data.favorite(item.film?.assetId||item.id,next);
      if(!this.isConnected)return;
      item.favorite=next;
      this.nav.favorites=Math.max(0,(this.nav.favorites||0)+(next?1:-1));
      this.requestUpdate();
    }catch{/* A failed write must leave the old star in place. */}
    finally{this.changing.delete(item.id);}
  }
  private hit(e:MouseEvent){
    const el=e.target as Element,b=el.closest('button'),d=b?.dataset||{};
    if(d.iesAction==='close')return this.setup.close();
    if(this.busy||b?.disabled)return;
    if(d.iesChoose){if(!this.loading)this.pick(this.items.find(i=>i.id===d.iesChoose));return;}
    if('iesUse'in d)return this.setup.multiple?void this.use([...this.picks.values()]):this.pick(this.current);
    if(d.iesExpand){
      if(this.expanded.has(d.iesExpand))this.expanded.delete(d.iesExpand);
      else this.expanded.add(d.iesExpand);
    }else if(d.iesScope){
      this.scope=JSON.parse(d.iesScope);
      if(this.scope.kind==='folder')this.expanded.add(JSON.stringify([this.scope.sourceId,this.scope.folder||'']));
      return void this.load();
    }else if(d.iesFlow&&this.flow!==d.iesFlow){
      this.flow=d.iesFlow;
      return void this.load();
    }else if(d.iesMedia){
      if(d.iesMedia!==this.setup.media)this.open(d.iesMedia as Media);
    }else if(d.iesSize){
      this.size=d.iesSize as Size;
      try{keepChoice(localStorage,sizeKey,this.size);}catch{/* Storage is optional. */}
    }else if(d.iesAction==='favorite')return void this.favorite();
    else if(d.iesAction==='retry')return void this.load();
    else if(d.iesAction==='next')return void this.load(true);
    else{
      const id=el.closest<HTMLElement>('[data-ies-pick]')?.dataset.iesPick;
      if(!id)return;
      this.selected=id;
      if(this.setup.multiple)return this.pick(this.current);
    }
    this.requestUpdate();
  }
  private async keys(e:KeyboardEvent){
    if((e.target as Element).matches('input,select,textarea')||!this.items.length||this.busy)return;
    const n=sizes[this.size],at=this.items.findIndex(i=>i.id===this.selected);
    const step:Record<string,number>={ArrowRight:1,ArrowLeft:-1,ArrowDown:n,ArrowUp:-n};
    if(e.key==='Enter'&&at>=0){e.preventDefault();this.pick(this.items[at]);}
    else if(step[e.key]){
      e.preventDefault();
      this.selected=this.items[Math.min(this.items.length-1,Math.max(0,Math.max(0,at)+step[e.key]))].id;
      this.requestUpdate();
      await this.updateComplete;
      this.grid.querySelector('.is-selected')?.scrollIntoView({block:'nearest'});
    }
  }
  private tile(item:Asset,index?:number){
    const {multiple,icon,tr}=this.setup,pic=safeThumb(item.thumbnailUrl),name=nameOf(item),lines=filmLines(item,tr,this.nav.films,this.setup.here);
    return html`<div class="ies-tile${this.selected===item.id?' is-selected':''}${index?' is-picked':''}"
      data-ies-pick=${item.id} title=${[name,...lines].join('\n')} aria-pressed=${multiple?!!index:nothing}
      @dblclick=${()=>{if(!multiple&&!this.loading)this.pick(item);}}>
      ${multiple?html`<span class="ies-check" aria-hidden="true">${index||''}</span>`:nothing}
      <div class="ies-thumb" aria-hidden="true">${pic?html`<img src=${pic} alt="" loading="lazy" @error=${(e:Event)=>{(e.target as HTMLElement).hidden=true;}} @load=${(e:Event)=>{(e.target as HTMLElement).hidden=false;}}>`:icon(this.mark)}</div>
      ${item.favorite?html`<span class="ies-mark is-star ies-tile-star"></span>`:nothing}
      <span class="ies-tile-name">${name}</span>${lines.length?html`<span class="ies-tile-name ies-line">${lines[0]}</span>`:nothing}
      ${multiple?nothing:html`<button type="button" class="ies-quick" data-ies-choose=${item.id} ?disabled=${this.busy}>${tr(this.choosing?'choosing':'choose')}</button>`}
    </div>`;
  }
  protected render(){
    const {tr,media,medias,here,multiple,close,icon}=this.setup,film=this.scope.kind==='film';
    const use=multiple?this.picks.size?tr('useMany',{count:this.picks.size}):tr('pickMany'):tr(media==='image'?'useThis':'choose');
    const button=(action:string,label:string,off=false)=>html`<button type="button" class="button" data-ies-action=${action} ?disabled=${off}>${tr(label)}</button>`;
    const order=new Map([...this.picks.keys()].map((id,i)=>[id,i+1]));
    const mode=this.scope.kind==='recent'?'recent':film||this.sort==='name'?'all':'';
    return html`<dialog class="ies-dialog ies-browser" aria-labelledby="picker-title" @click=${this.hit} @keydown=${this.keys}
      @cancel=${(e:Event)=>{e.preventDefault();close();}} @close=${()=>{if(this.isConnected)close();}}>
      <header><div><h2 id="picker-title">${tr('assetsTitle')}</h2><p>${tr('assetsDescription')}</p></div>${button('close','close')}</header>
      <div class="ies-body">
        <aside class="ies-rail" data-ies-rail>${navigation(tr,this.scope,this.nav,this.tree,this.expanded,this.recents,here)}</aside>
        <main class="ies-center">
          <div class="ies-tools">
            ${medias?html`<div class="ies-sizes" role="group" aria-label=${tr('media')}>${medias.map(k=>html`<button type="button" data-ies-media=${k} aria-pressed=${k===media}>${tr('media_'+k)}</button>`)}</div>`:nothing}
            <input type="search" data-ies-search placeholder=${tr(media==='image'?'searchWide':'search')} aria-label=${tr('search')} ?disabled=${this.busy} @input=${this.search}>
            ${film?nothing:html`<select data-ies-sort aria-label=${tr('sort')} @change=${(e:Event)=>{if(!this.busy){this.sort=(e.target as HTMLSelectElement).value;void this.load();}}}>
              ${['recent','oldest','name'].map(k=>html`<option value=${k}>${tr('sort_'+k)}</option>`)}
            </select>`}
            ${media==='image'&&!film?html`<div class="ies-sizes" role="group" aria-label=${tr('flowFilter')}>${flows.map(k=>html`<button type="button" data-ies-flow=${k} aria-pressed=${k===this.flow}>${tr('flow_'+k)}</button>`)}</div>`:nothing}
            <div class="ies-sizes" role="group" aria-label=${tr('tileSize')}>${Object.keys(sizes).map(k=>html`<button type="button" data-ies-size=${k} aria-pressed=${k===this.size}>${tr('size_'+k)}</button>`)}</div>
          </div>
          <nav class="ies-crumb" data-ies-crumb aria-label=${tr('where')}>${crumbs(tr,this.scope,this.tree)}</nav>
          <div class="ies-error-row" data-ies-asset-error ?hidden=${!this.error}><p class="ies-error" role="alert">${this.error}</p>${button('retry','retry',this.loading||this.busy)}</div>
          <div class="ies-grid" data-ies-list style="--ies-columns:${sizes[this.size]}" aria-busy=${this.loading||this.choosing} @scroll=${this.more}>
            ${timeline(tr,this.items,mode,i=>this.tile(i,order.get(i.id)))}
            ${this.loading?html`<p class="ies-empty" role="status">${tr('loading')}</p>`:
              !this.items.length&&!this.next?html`<p class="ies-empty">${tr(this.error?'loadFailed':this.total?'pageEmpty':this.q.trim()||this.flow!=='all'||this.scope.kind!=='all'?'noMatches':'empty')}</p>`:
              this.next?html`<div class="ies-more" data-ies-more>${button('next','loadMore',this.busy)}</div>`:nothing}
          </div>
        </main>
        <aside class="ies-detail" data-ies-detail>${detail(tr,this.current,icon,this.mark,this.current?filmLines(this.current,tr,this.nav.films,here):[])}</aside>
      </div>
      <footer><span data-ies-pages><span>${tr('range',{first:this.items.length?1:0,last:this.items.length,total:this.total})}</span></span>
        <p class="ies-keys">${tr('keysHelp')}</p>${button('close','close')}
        <button type="button" class="button primary" data-ies-use ?disabled=${this.busy||(multiple?!this.picks.size:!this.current)}>${this.choosing?tr('choosing'):use}</button>
      </footer>
    </dialog>`;
  }
}
customElements.define('awiw-asset-browser',AssetBrowser);
