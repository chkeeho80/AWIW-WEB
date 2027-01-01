import {reportDetail} from '../../parts/library/subject.ts';
import { LitElement, html, nothing } from 'lit';
import { koEn as L } from '../../../shared/i18n.js';
import { base,motionReduced } from '../../parts/base.ts';
import { titleStyle,libraryTitle,countText } from '../../parts/library/title.ts';
import {Folders} from '../../parts/library/folders.ts';
import {folderStyle} from '../../parts/library/folder-style.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {FileActions} from '../../parts/library/file-actions.ts';
import {dialogStyle} from '../../parts/library/modal.ts';
import {lostFolders} from '../../data/library-folders.ts';
import {Selection} from './selection.ts';
import {pickStyle} from './pick-style.ts';
import { readTable,readStatus,type ImageTable } from '../../data/library-table.ts';
import { findImages,findByLikeWords,Shelves } from '../../data/library-media.ts';
import { styles } from './styles.ts';
import { Wall,searchHelp,type Door } from './wall.ts';
import { arrangements,clamp,H,type Arrangement,type Box,type Picture,type View } from './camera.ts';
import { linkStyle } from '../../parts/library/link-style.ts';
import { Detail } from './detail.ts';
import { detailStyle } from './detail-style.ts';
import { Desk } from './desk.ts';
import type { ImageContext } from './index.ts';

type Place={count:number;by:Arrangement;view:View;id?:string};
let last:Place|undefined;
export class ImageLibrary extends LitElement {
  static styles = [base, titleStyle, styles, detailStyle, linkStyle, pickStyle, folderStyle, dialogStyle, fileStyle];
  context!: ImageContext;
  private readonly wall = new Wall(this, () => this.requestUpdate());
  private readonly life = new AbortController();
  private readonly refresh=()=>this.requestUpdate();
  private readonly files=new FileActions(this.life.signal,this.refresh,(ids,removed)=>{
    if(removed&&this.desk){
      const gone=new Set(ids);
      if(this.detail?.current&&gone.has(this.detail.current))this.detail.back(false);
      const {camera,tiles}=this.desk;
      // Only remove files confirmed by the server, even for a partial result.
      for(const unit of camera.units)if(gone.has(camera.data.ids[unit.i])){
        unit.gone=true;unit.hit=false;
        tiles.selected.delete(unit.i);
      }
      tiles.invalidate();
    }
    this.watch(250);
  },message=>this.context.toast?.(message));
  private shelves=new Shelves(this.life.signal,this.refresh);
  private pick?:Selection;
  private folders?:Folders;
  /** With no picture at all: the folders that cannot be reached now, so an unplugged drive is not called an empty library. */
  private lost:string[]=[];
  private async lookForFolders(){
    if(this.desk?.camera.units.length){this.lost=[];return;}
    try{const lost=await lostFolders(this.life.signal);if(lost.join()!==this.lost.join()){this.lost=lost;this.requestUpdate();}}catch{/* asked again with the next look */}
  }
  private folderRefresh=0;
  private toggleFolders=()=>{
    this.pick?.closeMenu();
    if(!this.folders)this.folders=new Folders(this.context,this.life.signal,this.refresh,()=>{
      this.folderRefresh++;
      this.watch(0);
    });
    this.folders.toggle();
  };
  private generation=new AbortController();
  private loop=0;
  private checking=false;
  private progress='';
  private desk?:Desk;
  private detail?:Detail;
  private destination?:Place;
  private remember=()=>{
    const c=this.desk?.camera;
    if(!c||this.landing)return;
    this.destination={count:c.units.length,by:c.by,view:{...(this.detail?.before||c.view)},id:this.detail?.current};
  };
  private pending='';
  private landing=false;
  private arrived=false;
  private query='';
  private hits?:Set<string>;
  private near?:Set<string>;
  private nearCount=0;
  private box?:Box;
  private count=0;
  private debounce=0;
  private findTimer=0;
  private seekTimer=0;
  private searchRequest?:AbortController;
  private message = L('책상에 그림을 펼치는 중…','Laying the pictures out…');

  protected async firstUpdated() {
    const {signal} = this.life;
    const door=this.context.door;
    if(door){
      door.open=id=>this.asked(id);
      door.close=()=>{
        this.pending='';door.want='';
        if(this.detail?.asked)this.detail.back(true,false);
      };
    }
    this.renderRoot.addEventListener('click',e=>{
      const el=e.target as Element;
      if(!el.closest('.lt-more,[data-lt-act=more]'))this.detail?.closeMore();
      if(!el.closest('.lt-tray'))this.pick?.closeMenu();
    },{signal});
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||this.detail?.inDialog||this.renderRoot.querySelector('dialog[open]')||document.querySelector('dialog[open]'))return;
      if(this.folders?.shown){e.preventDefault();this.folders.close();}
      else if(this.detail?.active){e.preventDefault();if(!this.detail.closeMore())this.detail.back();}
      else if(this.pick&&this.desk?.picking&&!this.landing&&!(e.composedPath()[0] instanceof HTMLInputElement)){
        e.preventDefault();if(!this.pick.closeMenu())this.pick.set(false);
      }
    },{signal});
    const observer=new ResizeObserver(()=>this.moveSegment());
    observer.observe(this.renderRoot.querySelector('.lt-seg')!);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    let data:ImageTable|undefined;
    // Asked again by itself until it can be read.
    while(!data)try{data=await readTable(signal);}
    catch(e){
      if(signal.aborted)return;
      this.message=L('그림을 읽지 못해 다시 읽고 있어요: ','The pictures could not be read. Trying again: ')+(e as Error).message;
      this.requestUpdate();
      await new Promise(done=>setTimeout(done,3000));
    }
    if(signal.aborted)return;
    try {
      const place=last;last=undefined;
      this.install(data);
      const c=this.desk!.camera;
      if(!this.pending&&!door?.want&&place&&place.count===data.ids.length&&place.count){
        if(place.by!==c.by)c.layout(place.by);
        c.view=place.view;c.keep();
        const target=place.id?c.units[data.ids.indexOf(place.id)]:undefined;
        if(target)this.detail?.open(target,false,true);
      }else this.home();
      this.watch(data.stale||data.tiles.waiting?250:4000);
      const want=this.pending||door?.want;
      if(want){if(door)door.want='';this.asked(want);}
    } catch (e) {
      if (signal.aborted) return;
      this.message = L('그림을 읽지 못했어요: ','The pictures could not be read: ') + (e as Error).message;
      this.requestUpdate();
    }
  }

  private install(data:ImageTable){
    const old=this.desk,ids=this.pick?.ids||[];
    this.stopSearch();
    this.generation.abort();this.generation=new AbortController();
    const desk=this.desk=new Desk(this.renderRoot.querySelector('canvas')!,data,p=>this.open(p),()=>this.home());
    if(old){
      const index=new Map(data.ids.map((id,i)=>[id,i]));
      desk.tiles.reuse(old.tiles,index);
      old.dispose();
      if(old.camera.by!=='time')desk.camera.layout(old.camera.by);
      desk.camera.view={...old.camera.view};desk.camera.keep();
      for(const id of ids){const i=index.get(id);if(i!==undefined)desk.tiles.selected.add(i);}
      desk.picking=old.picking;
    }
    const app={...this.context,remember:this.remember,show:(id:string)=>this.asked(id)};
    this.pick=new Selection(desk,app,this.files,this.refresh,this.shelves);
    this.detail=new Detail(desk,app,this.shelves,this.pick,this.files,this.generation.signal,this.refresh,q=>{
      this.detail?.back(false);
      this.renderRoot.querySelector<HTMLInputElement>('.lt-find input')!.value=q;
      this.search(q);
    });
    if(old&&(this.landing||!data.ids.length))this.wall.show(desk.camera);
    if(!data.ids.length){this.landing=this.arrived=true;void this.lookForFolders();}
    if(this.query)this.search(this.query);
    this.requestUpdate();
  }

  private watch(delay:number){
    clearTimeout(this.loop);
    if(this.life.signal.aborted)return;
    this.loop=window.setTimeout(()=>this.poll(),delay);
  }
  private async poll(){
    const signal=this.life.signal,d=this.desk;
    if(!d||this.checking||signal.aborted)return;
    if(document.hidden){this.watch(4000);return;}
    this.checking=true;
    let delay=4000;
    try{
      const status=await readStatus(signal);
      if(signal.aborted||!status?.key||this.desk!==d)return;
      if(status.stale){delay=700;return;}
      if(!d.camera.units.length)await this.lookForFolders();
      // A completed folder change can precede a new status key.
      const refresh=this.folderRefresh;
      if(refresh||status.key!==d.camera.data.key){
        if(this.busy()){delay=500;return;}
        const data=await readTable(signal);
        if(signal.aborted||data.stale||this.busy()){delay=700;return;}
        this.install(data);
        if(this.folderRefresh===refresh)this.folderRefresh=0;
      }else if(status.tiles)this.desk.tiles.loadSheets(status.tiles.version);
      if(this.pending)this.asked(this.pending,true);
      const tiles=status.tiles;
      const percent=tiles?Math.floor(100*tiles.ready/Math.max(1,tiles.ready+tiles.waiting)):0;
      const progress=tiles?.waiting?L(' · 멀리서 볼 그림 준비 중 '+percent+'%',' · preparing far pictures '+percent+'%'):'';
      if(progress!==this.progress){this.progress=progress;this.requestUpdate();}
    }catch{delay=8000;}
    finally{this.checking=false;this.watch(delay);}
  }

  private busy(){
    return this.desk?.moving||this.detail?.active||this.pick?.comparing||!!this.renderRoot.querySelector('dialog[open]');
  }

  private moveSegment(){
    const button=this.renderRoot.querySelector<HTMLElement>('.lt-seg .is-on');
    if(!button)return;
    const style=button.parentElement!.style;
    style.setProperty('--x',button.offsetLeft+'px');
    style.setProperty('--w',button.offsetWidth+'px');
  }


  protected updated(){
    this.wall.syncImages();
    this.moveSegment();
    this.detail?.sync(this.renderRoot);
    reportDetail(this,this.detail?.current);
  }

  disconnectedCallback() {
    last=this.destination;
    reportDetail(this);
    const door=this.context.door;
    if(door){delete door.open;delete door.close;}
    this.generation.abort();
    clearTimeout(this.loop);
    this.life.abort();
    this.stopSearch();
    this.wall.stop();
    this.desk?.dispose();
    super.disconnectedCallback();
  }

  private stopSearch(){
    clearTimeout(this.debounce);
    clearTimeout(this.findTimer);
    clearTimeout(this.seekTimer);
    this.searchRequest?.abort();
  }

  private home(){
    const d=this.desk;
    if(!d)return;
    this.stopSearch();
    this.detail?.back(false);
    this.destination=undefined;
    this.query='';
    this.hits=this.near=undefined;this.nearCount=0;
    this.box=undefined;
    d.tiles.hover=undefined;
    d.tiles.searching=false;
    d.camera.match('');
    d.tiles.invalidate();
    this.renderRoot.querySelectorAll('input').forEach(input=>input.value='');
    this.landing=true;
    this.arrived=false;
    this.wall.show(d.camera);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!this.landing||!this.isConnected)return;
      this.arrived=true;
      this.requestUpdate();
      // Restore keyboard search without stealing focus from the application shell.
      const atEntry=document.activeElement===document.body&&!motionReduced();
      if(atEntry||this.matches(':focus-within')){
        this.renderRoot.querySelector<HTMLInputElement>('.lt-word input')?.focus({preventScroll:true});
      }
    }));
  }

  private down(){
    if(!this.landing||!this.desk?.camera.units.length)return;
    this.landing=this.arrived=false;
    this.wall.stop();
    clearTimeout(this.debounce);
    this.requestUpdate();
  }

  private open(p:Picture){
    clearTimeout(this.findTimer);
    this.pending='';
    this.detail?.open(p);
  }

  /** `sure`: the list was just checked. A picture made a moment ago is not in the list yet, so a miss waits for that check once. */
  private asked(id:string,sure=false){
    this.pending='';
    if(!this.desk){this.pending=id;return;}
    const c=this.desk.camera,p=c.units[c.data.ids.indexOf(id)];
    if(!p&&!sure){this.detail?.back(false,false);this.pending=id;this.watch(0);return;}
    if(!p||p.gone){
      this.context.toast?.(L('그 그림은 책상에 없어요 · 파일이 없어졌거나 폴더 등록이 풀렸어요','That picture is not on the table · its file is gone or its folder was unregistered'));
      this.context.door?.closed?.();
      return;
    }
    if(this.detail?.current===id){this.detail.open(p,true);return;}
    this.stopSearch();
    this.down();
    this.detail?.back(false,false);
    this.folders?.close();
    this.pick?.set(false);
    c.view=c.fit({x0:p.x,y0:p.y,x1:p.x+p.w,y1:p.y+H},Math.min(c.width,c.height)*.3);
    this.detail?.open(p,true);
  }

  private arrange(by:Arrangement){
    const d=this.desk;
    if(!d||by===d.camera.by)return;
    d.arrange(by);
    if(this.query){
      this.box=d.camera.match(this.query,this.hits,this.near).box;
      d.fly(d.camera.fit(this.box),950,false);
    }
    this.requestUpdate();
  }

  private through(door:Door){
    const d=this.desk;
    if(!d)return;
    const c=d.camera;
    if(door.kind==='favorite'){
      this.search('★');
      this.down();
      if(this.box)d.fly(c.fit(this.box,150),1050,false);
      return;
    }
    this.arrange(door.kind);
    this.down();
    const g=c.groups.find(i=>i.key===door.key);
    if(!g)return;
    const k=clamp(Math.min((c.width-160)/g.w,(c.height-300)/g.h),.62,1.2);
    d.fly({k,x:Math.max(70,(c.width-g.w*k)/2)-g.x*k,y:200-g.y*k},1050,false);
  }

  private search(value:string){
    const d=this.desk;
    if(!d)return;
    this.stopSearch();
    const q=this.query=value.trim();
    this.hits=this.near=undefined;this.nearCount=0;
    if(this.landing)this.renderRoot.querySelector<HTMLInputElement>('.lt-find input')!.value=q;
    const show=(remote:boolean,near?:Set<string>)=>{
      const {box,found,letters}=d.camera.match(q,this.hits,near);
      this.near=near;this.box=box; this.count=letters;this.nearCount=found.length-letters;
      d.tiles.searching=!!q;
      d.tiles.invalidate();
      if(this.landing)this.wall.results(q,found);
      else if(near&&letters){this.requestUpdate();return;}
      else if(this.detail?.active){this.requestUpdate();return;}
      else if(!remote)this.findTimer=window.setTimeout(()=>d.fly(d.camera.fit(box,box?150:70)),280);
      else if(box)d.fly(d.camera.fit(box,150));
      this.requestUpdate();
    };
    show(false);
    if(!q||q==='★'||/^\.[a-z0-9]{2,5}$/i.test(q)||q==='#'||q==='@')return;
    const request=this.searchRequest=new AbortController();
    this.seekTimer=window.setTimeout(async()=>{
      try{
        const hits=await findImages(q,request.signal);
        if(request.signal.aborted||this.desk!==d)return;
        this.hits=hits;
        show(true);
        if(/^[#@]/.test(q)||[...q].length<2)return;
        const near=await findByLikeWords(q,request.signal);
        if(near&&!request.signal.aborted&&this.desk===d)show(true,near);
      }catch{ if(!request.signal.aborted&&this.desk===d&&this.landing&&!this.count)this.wall.unread(); }
    },320);
  }

  private toolbar() {
    const d=this.desk, c=d?.camera;
    const labels=[L('시간','Time'),L('모델','Model'),L('폴더','Folder'),L('모양','Shape')];
    const home=()=>this.home();
    const number=c?L(`${countText(c.units.length)}장`,`${countText(c.units.length)} pictures`):'';
    return html`
      ${libraryTitle(L('라이브러리 · 이미지','Library · Images'),L('맞이하는 화면으로','Back to the landing'),home,number,'lt-id')}
      <header class="lt-top">
        <div class="lt-lens" role="toolbar" aria-label=${L('책상 정리','Arrange the table')}>
          <button type="button" class="lt-home" @click=${home} title=${L('맞이하는 화면으로','Back to the landing')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1Z"/></svg></button>
          <div class="lt-seg">${arrangements.map((by,i)=>html`<button type="button" class=${by===(c?.by??'time')?'is-on':''}
            @click=${()=>this.arrange(by)}>${labels[i]}</button>`)}</div>
          <span class="lt-lens-label">${L('별로 모으기','gathers the table')}</span>
          <label class="lt-find"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search"
            placeholder=${L('비추기 — 이름, 모델, 프롬프트, #태그, @컬렉션','Light up — name, model, prompt, #tag, @collection')}
            title=${searchHelp()} autocomplete="off" spellcheck="false"
            @input=${(e:Event)=>this.search((e.target as HTMLInputElement).value)}><span>${!this.query?'':!this.nearCount?L(`${countText(this.count)}장 비춤`,`${countText(this.count)} lit`):html`${L(html`<b>${countText(this.count)}</b>장에 그 글자`,html`<b>${countText(this.count)}</b> with these letters`)} · ${L(html`비슷한 글의 그림 <b>${countText(this.nearCount)}</b>장`,html`<b>${countText(this.nearCount)}</b> from similar words`)}`}</span></label>
          <button type="button" class="lt-fit" @click=${()=>{if(c)d?.fly(c.fit());}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>${L('전체','All')}</button>
          <button type="button" class=${d?.picking?'lt-fit is-on':'lt-fit'} data-lt-pick @click=${()=>this.pick?.set(!d?.picking)}
            title=${L('여러 장을 골라 한꺼번에 옮기고, 지우고, 컬렉션에 넣어요. Ctrl을 누른 채 그림을 눌러도 돼요','Pick many to move, delete or collect at once. Ctrl+click a picture also works')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h10v10H4zM10 9h10v10H10z"/></svg>${L('고르기','Pick')}</button>
        </div>
        <button type="button" class="lt-folders" @click=${this.toggleFolders}
          title=${L('그림이 든 폴더를 추가하고, 다시 읽고, 등록을 풀어요','Add folders of pictures, read them again, unregister them')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3Z"/></svg>${L('폴더 관리','Folders')}</button>
      </header>
      <p class="lt-hint"><b>${L('휠','Wheel')}</b> ${L('다가가기 · 물러나기','closer · back')} <i></i> <b>${L('끌기','Drag')}</b> ${L('옮기기','move')} <i></i> ${L('충분히 다가가면 그 그림이 열려요','walk right up to a picture and it opens')}<span>${this.progress}</span></p>
    `;
  }

  protected render(){
    const d=this.desk, empty=d&&!d.camera.units.length;
    const down=()=>this.down();
    return html`<section class=${['library-table',this.landing?'is-landing':'',this.arrived?'is-arrived':'',empty?'is-empty':'',this.folders?.shown?'is-shed':'',d?.picking?'is-picking':'',this.detail?.active?'is-focused':'',this.detail?.settled?'is-settled':''].join(' ')}>
      ${this.detail?.tint()}
      <canvas class="lt-canvas" @pointerdown=${()=>this.folders?.close()} aria-label=${L('라이브러리의 모든 그림','Every picture in the library')}></canvas>
      <div class="lt-landing" @wheel=${(e:WheelEvent)=>{e.preventDefault();if(Math.abs(e.deltaY)>2)down();}}>
        ${this.wall.view({
          down, open:i=>{
            if(!d)return;
            const c=d.camera,p=c.units[i],k=.9;
            c.view={k,x:c.width/2-(p.x+p.w/2)*k,y:c.height/2-(p.y+H/2)*k};
            down();this.open(p);
          }, through:door=>this.through(door),
          search:q=>{clearTimeout(this.debounce);this.debounce=window.setTimeout(()=>this.search(q),240);},
          enter:()=>{if(this.query&&d){down();d.fly(d.camera.fit(this.box,this.box?150:70),1050,false);}},
          create:()=>this.context.openCreate(), folders:this.toggleFolders
        },this.lost)}
        ${empty ? nothing : html`<button type="button" class="lt-descend" @click=${down}>
          ${L('휠을 굴리면 책상으로 내려가요','Roll the wheel to step down to the table')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>`}
      </div>
      <p class=${d?'lt-loading is-gone':'lt-loading'}>${this.message}</p>
      ${this.toolbar()}
      ${this.detail?.view()}
      ${this.folders?.view()}
      ${this.pick?.view(this.query?this.count:0)}
      ${this.files.view()}
      <awiw-large-picture></awiw-large-picture>
    </section>`;
  }
}
customElements.define('awiw-library-images',ImageLibrary);
