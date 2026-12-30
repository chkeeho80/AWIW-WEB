import {zoomOf} from '../../parts/side-menu.ts';
import {reportDetail} from '../../parts/library/subject.ts';
import {html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as L} from '../../../shared/i18n.js';
import {base} from '../../parts/base.ts';
import {titleStyle} from '../../parts/library/title.ts';
import {mediaStyle} from '../../parts/library/media-style.ts';
import {dialogStyle} from '../../parts/library/modal.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {linkStyle} from '../../parts/library/link-style.ts';
import {ModelSearch} from '../../parts/library/model-search.ts';
import {MediaLibrary} from '../../parts/library/media-library.ts';
import {collections,editModelLink,type Collection,type LinkEdit} from '../../data/library-media.ts';
import {getTrack,type Track,type TrackInfo} from '../../data/library-tracks.ts';
import {failureOf} from '../../data/live.ts';
import {aspect,clamp,Film,monthName,shownIfRead,spool} from './film.ts';
import {caption,detail,summary} from './detail.ts';
import {styles} from './styles.ts';

let last:string|undefined;
type Open={item:Track;record?:TrackInfo;collections:Collection[];busy:boolean;editing:boolean};
export class VideoLibrary extends MediaLibrary{
  static styles=[base,styles,titleStyle,mediaStyle,dialogStyle,fileStyle,linkStyle];
  protected media='video' as const;
  private film!:Film;
  private root!:HTMLElement;
  private far=false;
  private visited=false;
  private active?:Open;
  private leaving?:Open;
  private search?:ModelSearch;
  private notes=new Map<string,TrackInfo>();
  private playTimer=0;
  private hoverTimer=0;
  private noteTimer=0;
  private exitTimer=0;
  private releaseTimer=0;
  private closing=false;
  private viewer=0;
  private resize=new ResizeObserver(()=>{this.film.layout();this.fit();});
  private get<T extends HTMLElement=HTMLElement>(s:string){return this.root.querySelector<T>(s)!;}
  protected selected(){return this.active?.item.id||this.film?.current?.id;}
  protected occupied(){return this.far||!!this.active||this.film.moving;}
  protected present(items:Track[],keep?:string){
    const data=spool(items);this.shown=data.order;
    if(this.query)this.setFar(false);
    if(this.picking){
      const ids=new Set(items.map(v=>v.id));for(const id of this.chosen)if(!ids.has(id))this.chosen.delete(id);
    }
    this.film.reset(data,keep);this.requestUpdate();
  }
  protected firstUpdated(){
    this.root=this.renderRoot.querySelector('.library-reel')!;
    this.film=new Film(this.root,this.signal,this.focusFrame,()=>this.far||!!this.active||this.covered,this.play,()=>this.open(this.film.current));
    document.addEventListener('keydown',this.key,{signal:this.signal});
    this.resize.observe(this.root);this.start(last);
  }
  disconnectedCallback(){
    last=this.selected()||last;this.viewer++;this.resize.disconnect();
    for(const timer of [this.playTimer,this.hoverTimer,this.noteTimer,this.exitTimer,this.releaseTimer])clearTimeout(timer);
    this.search?.stop();this.keepNotes(this.active?.record);
    this.root?.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load();});
    super.disconnectedCallback();
  }
  protected updated(){reportDetail(this,this.active?.item.id);this.film?.paint();this.fit();}
  private fit(){
    const cap=this.get('.lr-cap'),all=this.get('.lr-all');
    cap.classList.remove('is-tight','is-tighter');
    for(const name of ['is-tight','is-tighter'])if(cap.getBoundingClientRect().bottom>all.getBoundingClientRect().top+4)cap.classList.add(name);
    const video=this.get<HTMLVideoElement>('.lr-big-screen video'),v=this.active?.item;
    if(video&&v){
      const r=(v.width||9)/(v.height||16),w=this.root.clientWidth;
      const h=Math.max(160,Math.min(this.root.clientHeight*.8,(w-184-Math.min(380,w*.3))/r));
      video.style.height=Math.round(h)+'px';video.style.width=Math.round(h*r)+'px';
    }
  }
  private focusFrame=(v?:Track)=>{
    this.get('.lr-glow').style.backgroundImage=v?.thumbnailUrl?'url('+JSON.stringify(v.thumbnailUrl)+')':'';
    this.requestUpdate();clearTimeout(this.noteTimer);
    if(v&&!this.notes.has(v.id))this.noteTimer=window.setTimeout(async()=>{
      try{
        const d=await getTrack(v.id,this.signal);
        if(this.notes.size>=128)this.notes.delete(this.notes.keys().next().value!);
        this.notes.set(v.id,d);
        if(this.film.current===v)this.requestUpdate();
      }catch{/* Metadata is optional on the strip. */}
    },500);
  };
  private play=(on:boolean)=>{
    if(!on){
      clearTimeout(this.playTimer);this.playTimer=0;
      this.root.querySelectorAll<HTMLVideoElement>('.lr-fr video').forEach(v=>{v.pause();v.remove();});
      return;
    }
    if(this.get('.lr-fr video'))return;
    clearTimeout(this.playTimer);
    this.playTimer=window.setTimeout(()=>{
      const cell=this.get('.lr-cell.is-on .lr-fr:not(.is-gone)'),v=this.film.current;
      if(!cell||!v?.videoUrl||this.occupied()||this.covered){this.playTimer=0;return;}
      const el=document.createElement('video');el.muted=el.loop=el.playsInline=true;
      el.oncanplay=()=>el.classList.add('is-ready');el.src=v.videoUrl;cell.append(el);void el.play().catch(()=>{});
    },300);
  };
  private setFar(on:boolean){
    if(on&&!this.shown.length)return;
    this.far=on;this.visited||=on;this.hover();this.play(false);
    if(!on)this.select(false);
    this.requestUpdate();
    if(on)void this.updateComplete.then(()=>{
      const month=this.film.data.frames[this.film.index]?.day.month;
      const h=this.get('[data-lr-month="'+month+'"]');
      this.get('.lr-far-in').scrollTop=h?h.offsetTop-8:0;
    });
  }
  private hover(tile?:HTMLElement,v?:Track){
    clearTimeout(this.hoverTimer);
    const box=this.get('.lr-float'),video=box.querySelector('video')!;
    box.classList.remove('is-on');video.pause();
    if(!tile||!v?.videoUrl||this.picking)return;
    this.hoverTimer=window.setTimeout(()=>{
      const parent=(box.offsetParent as HTMLElement)||this.root;
      const a=tile.getBoundingClientRect(),b=parent.getBoundingClientRect(),z=zoomOf(parent);
      const h=Math.round(420*clamp(this.root.clientHeight/1080,.55,1.7)),w=h*aspect(v),y=(a.top-b.top)/z;
      Object.assign(box.style,{width:w+'px',height:h+'px',left:clamp((a.left-b.left+a.width/2)/z-w/2,16,b.width/z-w-16)+'px',
        top:(y>h+110?y-h-12:(a.bottom-b.top)/z+12)+'px'});
      video.poster=v.thumbnailUrl||'';video.src=v.videoUrl!;void video.play().catch(()=>{});box.classList.add('is-on');
    },160);
  }
  private overview(){
    return html`<div class=${'lr-far'+(this.far?' is-on':'')} ?inert=${!this.far} @mouseleave=${()=>this.hover()}>
      <div class="lr-far-in">${this.visited?[...this.film.data.months].map(([month,list])=>html`
        <h3 data-lr-month=${month}>${monthName(month)}<span>${L(list.length+'개',list.length+' videos')}</span><button class="lr-link lr-far-month" @click=${()=>this.mark(list,!list.every(v=>this.chosen.has(v.id)))}>${L('이 달 모두','Whole month')}</button></h3>
        <div class="lr-far-tiles">${list.map(v=>html`<button data-lr-far=${v.id} class=${this.chosen.has(v.id)?'is-chosen':''} style=${'aspect-ratio:'+aspect(v)}
          @mouseenter=${(e:Event)=>this.hover(e.currentTarget as HTMLElement,v)} @mouseleave=${()=>this.hover()}
          @click=${(e:MouseEvent)=>{const i=this.shown.indexOf(v);if(this.picking)this.choose(i,e.shiftKey);else{this.setFar(false);this.film.center(i,true);}}}>
          <img loading="lazy" decoding="async" src=${v.thumbnailUrl||''} alt="" @load=${shownIfRead} @error=${shownIfRead}></button>`)}</div>`):nothing}</div>
      <div class="lr-float"><video muted loop playsinline></video></div><div class="lr-sel">${this.selection()}</div></div>`;
  }
  protected layer(filter:boolean){this.setFar(false);super.layer(filter);}
  protected async openById(id:string){
    const key=++this.viewer;
    try{
      const item=await this.direct(id);if(key!==this.viewer)return;
      const n=this.shown.indexOf(item);if(n>=0)this.film.center(n,true);
      void this.open(item,true);
    }catch(e){if(key===this.viewer){this.fail(failureOf(e).status===404?new Error(L('이 영상은 지금 라이브러리에 없어요','This video is not in the library now')):e);this.context.onDetailChange?.(null,{replace:true});}}
  }
  private fly(back:boolean){
    const video=this.get<HTMLVideoElement>('.lr-big-screen video'),a=this.get('.lr-cell.is-on .lr-fr')?.getBoundingClientRect();
    if(!video||!a?.width)return;
    const b=video.getBoundingClientRect(),z=this.root.getBoundingClientRect().width/this.root.clientWidth;
    if(!b.width)return;
    const offset={transform:`translate(${(a.left+a.width/2-b.left-b.width/2)/z}px,${(a.top+a.height/2-b.top-b.height/2)/z}px) scale(${a.width/b.width},${a.height/b.height})`};
    const end={transform:'none'};
    video.animate(back?[end,offset]:[offset,end],{duration:back?380:620,easing:'cubic-bezier(.22,.9,.24,1)',fill:back?'forwards':'none'});
  }
  private async open(item?:Track,quiet=false){
    if(!item)return;
    this.keepNotes(this.active?.record);
    this.viewer++;clearTimeout(this.exitTimer);clearTimeout(this.releaseTimer);this.closing=false;this.leaving=undefined;this.play(false);this.search?.stop();this.search=undefined;
    const first=!this.active;
    const session:Open={item,busy:false,editing:false,collections:[]};this.active=session;
    this.requestUpdate();if(!quiet)this.context.onDetailChange?.({type:'video',id:item.id});
    await this.updateComplete;
    if(this.active!==session||this.signal.aborted)return;
    if(first)this.fly(false);
    const video=this.get<HTMLVideoElement>('.lr-big video');
    void video.play().catch(()=>{if(this.active===session){video.muted=true;void video.play().catch(()=>{});}});
    try{
      const [record,shelves]=await Promise.all([getTrack(item.id,this.signal),collections('video',this.signal).catch(()=>[])]);
      if(this.active!==session)return;
      session.record=record;session.collections=shelves;this.requestUpdate();
    }catch(e){if(this.active===session&&!this.signal.aborted)this.fail(e);}
  }
  protected dismiss(quiet=false){
    this.viewer++;
    if(!this.active)return;
    this.keepNotes(this.active.record);
    this.fly(true);this.get<HTMLVideoElement>('.lr-big video')?.pause();
    this.search?.stop();this.search=undefined;this.leaving=this.active;this.active=undefined;
    this.closing=true;
    this.releaseTimer=window.setTimeout(()=>{this.leaving=undefined;this.requestUpdate();},300);
    this.exitTimer=window.setTimeout(()=>{this.closing=false;this.requestUpdate();},330);
    if(!quiet)this.context.onDetailChange?.(null);this.requestUpdate();
  }
  private step(n:number){
    const at=this.active?this.shown.indexOf(this.active.item):-1;
    if(at>=0&&this.shown[at+n]){this.film.center(at+n);void this.open(this.shown[at+n]);}
  }
  private key=(e:KeyboardEvent)=>{
    if(e.defaultPrevented||this.renderRoot.querySelector('dialog[open]')||document.querySelector('dialog[open]'))return;
    const typing=(e.composedPath()[0] as Element)?.matches?.('input,textarea,[contenteditable]');
    if(e.key==='Escape'){
      if(this.escapeLayer()){e.preventDefault();return;}
      if(this.active?.editing){this.active.editing=false;this.requestUpdate();}
      else if(this.active)this.dismiss();
      else if(this.far)this.setFar(false);
      else if(typing){this.get<HTMLInputElement>('.lr-find input').value='';this.find('');}
      return;
    }
    if(typing||this.covered)return;
    if(this.active){if(e.key==='ArrowRight')this.step(1);if(e.key==='ArrowLeft')this.step(-1);return;}
    if(e.key.toLowerCase()==='z')return this.setFar(!this.far);
    if(this.far||!this.shown.length)return;
    switch(e.key){
      case 'ArrowRight':this.film.shift(1);break;
      case 'ArrowLeft':this.film.shift(-1);break;
      case 'ArrowUp':this.film.day(-1);break;
      case 'ArrowDown':this.film.day(1);break;
      case 'Home':this.film.center(0);break;
      case 'End':this.film.center(this.shown.length-1);break;
      case 'Enter':void this.open(this.film.current);break;
      default:return;
    }
    e.preventDefault();
  };
  private async link(session:Open,edit:LinkEdit){
    if(this.active!==session||!session.record||session.busy)return;
    session.busy=true;this.requestUpdate();
    try{
      session.record=await editModelLink(session.record,edit) as TrackInfo;
      this.notes.set(session.item.id,session.record);
    }finally{session.busy=false;this.requestUpdate();}
  }
  private async save(e:SubmitEvent){
    e.preventDefault();
    const session=this.active,d=session?.record;if(!d||!session||session.busy)return;
    await this.saveNotes(d,e.target as HTMLFormElement,()=>session.editing=false);
  }
  private async action(e:MouseEvent){
    const target=e.target as HTMLElement,b=target.closest<HTMLElement>('[data-lr-act]');
    const a=b?.dataset.lrAct,id=b?.dataset.id||'',app=this.context;
    const s=this.active,v=s?.item||this.film.current,d=s?.record;
    if(!v)return;
    const data={assetId:v.id,name:v.file||v.name},text=summary(d).prompt;
    const model=target.closest<HTMLElement>('[data-lr-model]')?.dataset.lrModel;
    if(model)return app.openModel?.(model);
    if(!a){if(s&&(target.matches('.lr-big,.lr-big-screen')))this.dismiss();return;}
    try{
      switch(a){
        case 'big':return this.open(v);
        case 'big-close':return this.dismiss();
        case 'big-prev':case 'big-next':return this.step(a==='big-prev'?-1:1);
        case 'edit':return app.openEdit?.(data);
        case 'send':return app.sendVideo?.({...data,mediaType:'video'});
        case 'motion':return app.openMotion?.({...data,mediaType:'video',asset:d||v});
        case 'reuse':{
          const g=d?.videoGeneration;
          if(g?.settings)return app.openSettings?.({...data,environmentId:g.environmentId,promptId:g.promptId,fileIndex:g.fileIndex,settings:structuredClone(g.settings)});
          return;
        }
        case 'reminique':this.get<HTMLVideoElement>('.lr-big video')?.pause();return app.openReminique({id:v.id,signal:this.signal});
        case 'love':await this.love(v);this.film.refresh();return;
        case 'prompt':return app.openPrompt?.({positive:text,negative:d?.metadata?.negative||'',source:v.file,sourceReference:{type:'gallery',id:v.id}});
        case 'copy':await navigator.clipboard.writeText(text);app.toast?.(L('프롬프트를 복사했어요','Prompt copied'));return;
        case 'flow':if(d?.metadata)return app.openWorkflow?.({name:d.name,workflow:d.metadata.workflow||d.metadata.promptGraph,format:d.metadata.workflow?'comfy-ui':'comfy-api',source:{type:'gallery',id:d.id}});return;
        case 'move':case 'delete':case 'record':return this.fileAction(a,[d||v]);
      }
      if(!s||!d||s.busy)return;
      if(a==='note-edit'||a==='note-cancel'){
        s.editing=a==='note-edit';this.requestUpdate();await this.updateComplete;this.get('.lr-note-form input')?.focus();
      }else if(a==='collect'){
        s.busy=true;this.requestUpdate();
        try{await this.toggleCollection(d,id);}
        finally{s.busy=false;this.requestUpdate();}
      }else if(a==='resolve'||a==='unlink-model')await this.link(s,a==='resolve'?{action:'resolve'}:{action:'unlink',referenceKey:id});
      else if(a==='find-model'){
        const relation=d.relations?.find(r=>r.canLink&&r.referenceKey===id);if(!relation)return;
        this.search=new ModelSearch({key:id,name:relation.reference.name,close:()=>{this.search?.stop();this.search=undefined;this.requestUpdate();},
          open:app.openModel,preview:app.previewUrl,submit:edit=>this.link(s,edit),update:this.updateView});
        this.requestUpdate();
      }
    }catch(err){this.fail(err);}
  }
  private empty(){
    const pick=this.filters.current;
    if(this.error)return html`<h3>${L('영상을 불러오지 못했어요','The videos could not be read')}</h3><p>${this.error}</p>`;
    return this.shown.length ? '' : this.query ? html`<h3>${L('찾는 영상이 없어요', 'Nothing matches')}</h3>
      <p>${L('다른 말로 찾아 보세요. 프롬프트가 남아 있지 않은 영상은 파일 이름으로만 찾을 수 있어요.', 'Try other words. Videos without a saved prompt can only be found by file name.')}</p>` : (pick.view!=='all'||!!pick.format) ? html`<h3>${L('여기에 맞는 영상이 없어요', 'Nothing here')}</h3>
      <p>${this.filters.label}</p>
      <button type="button" class="lr-link" @click=${()=>this.filters.choose()}>${L('전체 영상 보기', 'Show all videos')}</button>` : html`<h3>${L('아직 영상이 없어요', 'No videos yet')}</h3>
      <p>${L('영상을 만들거나, 위의 폴더에서 영상이 든 폴더를 추가하면 여기에 줄지어 놓여요.', 'Make a video, or add a folder of videos under Folders above, and they will line up here.')}</p>`;
  }
  render(){
    const film=this.film,v=film?.current,days=film?.data.days||[],total=this.shown.length||1,s=this.active||this.leaving;
    let lastMonth='',at=-1;
    const classes=['library-reel',this.loading&&'is-loading',!this.loading&&!this.shown.length&&'is-empty',this.morePages&&'is-more',
      this.covered&&'is-folders',this.picking&&'is-choosing',this.chosen.size&&'has-chosen',(s||this.closing)&&'is-big',this.filters.label&&'is-picked'];
    return html`<div class=${classes.filter(Boolean).join(' ')}>
      <header class="lr-top">${this.headerTitle(L('라이브러리 · 영상','Library · Videos'),'lr-where')}
      <label class="lr-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg><input type="search" @input=${(e:InputEvent)=>{if(!e.isComposing)this.find((e.target as HTMLInputElement).value);}} @compositionend=${(e:Event)=>this.find((e.target as HTMLInputElement).value)} autocomplete="off" spellcheck="false" placeholder="${L('장면, 프롬프트, 파일 이름으로 찾기', 'Find by scene, prompt or file name')}"><span class="lr-count">${this.searchCount}</span></label>
      <div class="lr-tools">
      <button class="lr-choose" data-lr-act="choose" @click=${()=>{if(!this.far)this.setFar(true);this.hover();this.select(!this.picking);}}>${this.picking?L('고르기 끝','Done choosing'):L('고르기','Choose')}</button>
      <button data-lr-act="folders" @click=${()=>this.layer(false)}>${L('폴더','Folders')}</button>
      <button data-lr-act="far" @click=${()=>this.setFar(!this.far)}>${this.far?L('가까이 보기','Near view'):L('멀리 보기','Far view')}</button></div></header>
      <div class="lr-stage"><div class="lr-glow" ></div>
      <div class="lr-fade"><div class="lr-film"><div class="lr-ribbon"></div><div class="lr-frames"></div></div></div></div>
      <div class="lr-cap" @click=${this.action}>${v?caption(v,this.shown,this.context,this.notes.get(v.id)):nothing}</div>
      <div class="lr-all"><div class="lr-segs">${days.map(g=>html`<i style=${'left:'+g.from/total*100+'%;width:'+g.list.length/total*100+'%'}></i>`)}</div>
      <div class="lr-months">${days.map(g=>{
        if(g.month===lastMonth)return nothing;
        lastMonth=g.month;const p=g.from/total;if(at>=0&&p-at<.09)return nothing;
        at=p;return html`<span style=${'left:'+p*100+'%'}>${monthName(g.month)}</span>`;
      })}</div><i class="lr-now"></i><div class="lr-tip"></div></div>
      <p class="lr-hint">${L('휠, 끌기, ← → · 필름 넘기기　　↑ ↓ · 날짜 넘기기　　아래 줄 끌기 · 처음부터 끝까지　　Z · 멀리 보기', 'Wheel, drag, ← → · run the film　　↑ ↓ · days　　Drag the line below · start to end　　Z · far view')}<span class="lr-more">${L('　　나머지 영상을 읽는 중…', '　　reading the rest…')}</span></p>
      <div class="lr-empty">${this.empty()}</div><p class="lr-loading">${L('영상을 불러오는 중…', 'Bringing your videos…')}</p>
      ${this.overview()}
      <div class=${'lr-big'+(this.active?' is-on':'')} ?inert=${!this.active} @click=${this.action} @submit=${this.save}>
        ${s?keyed(s.item.id,html`<div class="lr-big-screen"><video controls loop playsinline poster=${s.item.thumbnailUrl||''} src=${s.item.videoUrl||nothing}></video></div>
          <aside class="lr-big-side">${detail(s.item,s.record,this.shown,this.context,s.collections,s.busy||this.noteBusy,s.editing)}</aside>
          <button class="lr-big-close" data-lr-act="big-close" aria-label=${L('닫기','Close')}>✕</button>`):nothing}
      </div>${this.folders.view()}${this.filters.view()}${this.fileWindows()}${this.search?.view()}
    </div>`;
  }
}
customElements.define('awiw-library-videos',VideoLibrary);
