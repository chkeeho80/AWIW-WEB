import {symbol} from '../../parts/library/icon.ts';
import {LitElement,html,nothing,render} from 'lit';
import {base} from '../../parts/base.ts';
import {libraryTitle,titleStyle} from '../../parts/library/title.ts';
import {FileActions} from '../../parts/library/file-actions.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {boards,production,section,source,tr,type Board,type FilmItem,type Take,type Work} from '../../data/library-film.ts';
import {groups,keyOf,tries,order,ORDERS,SECTIONS,type Order} from './works.ts';
import {ARROW,PLAY,bricks,folded,facts,large,picking,sortOptions,states,wall} from './views.ts';
import {playback} from './playback.ts';
import {styles} from './styles.ts';

type FilmContext={iconPath:(name:string)=>string;toast:(message:string)=>void};
type Layer='far'|'all'|'section'|'';
const failure=(e:unknown)=>e instanceof Error&&e.message||tr('failed');

export class FilmLibrary extends LitElement{
  static styles=[base,styles,titleStyle,fileStyle];
  context!:FilmContext;
  private events=new AbortController();
  private stage!:ReturnType<typeof playback>;
  private cache=new Map<string,Work>();
  private sort=order();
  private list:Board[]=[];
  private at=0;
  private sections:Record<string,number>={};
  private work?:Work;
  private turn=0;
  private layer:Layer='';
  private seen=new Set<Layer>();
  private q='';
  private take:Take='used';
  /** The card whose tries are open; none: one tile for each card. */
  private fold:string|null=null;
  private origin='';
  private total=0;
  private items?:FilmItem[];
  private error='';
  private request=0;
  private view:FilmItem[]=[];
  private pos=-1;
  /** Things chosen to be deleted from a section; none: a click shows the thing large. */
  private picked?:Set<string>;
  private anchor=-1;
  private files=new FileActions(this.events.signal,()=>this.requestUpdate(),ids=>this.gone(ids),s=>this.context.toast(s));
  private get current(){return this.list[this.at];}
  private from=(item:FilmItem)=>source(item,this.current?.id||'',this.work?.environmentId);
  private get scene(){return this.renderRoot.querySelector<HTMLElement>('.library-canvas')!;}
  private node(name:string){return this.scene.querySelector<HTMLElement>(`[data-lc="${name}"]`)!;}

  protected firstUpdated(){
    const {signal}=this.events,root=this.scene;
    this.stage=playback(this,root,this.from,signal);
    root.addEventListener('click',e=>this.hit(e.target as Element,e.shiftKey),{signal});
    root.addEventListener('error',e=>{
      const img=e.target;
      if(!(img instanceof HTMLImageElement)||img.dataset.lc||img.closest('.lc-mark'))return;
      const poster=img.closest('.lc-poster-pic');
      img.hidden=true;
      if(poster){
        const mark=document.createElement('i');
        mark.className='lc-mark';
        render(symbol(this.context.iconPath('director-board')),mark);
        poster.append(mark);
      }
    },{signal,capture:true});
    this.node('search').addEventListener('input',e=>{
      this.q=(e.target as HTMLInputElement).value.slice(0,120);
      this.requestUpdate();
    },{signal});
    let wheelAt=0;
    root.addEventListener('wheel',e=>{
      if(this.layer||this.pos>=0||Math.abs(e.deltaY)<8)return;
      e.preventDefault();
      const now=performance.now();
      if(now-wheelAt<520)return;
      wheelAt=now;
      void this.show(this.at+Math.sign(e.deltaY));
    },{signal,passive:false});
    document.addEventListener('keydown',e=>this.key(e),{signal});
    void this.start();
  }
  disconnectedCallback(){
    this.turn++;
    this.request++;
    this.events.abort();
    this.scene?.querySelectorAll('audio,video').forEach(i=>(i as HTMLMediaElement).pause());
    super.disconnectedCallback();
  }
  private async start(){
    const {signal}=this.events;
    try{
      const result=await boards(signal);
      if(signal.aborted)return;
      this.list=result.list.sort(ORDERS[this.sort]);
      this.sections=result.sections;
      if(this.list.length){
        const id=new URLSearchParams(location.hash.split('?')[1]).get('canvas');
        return this.show(Math.max(0,this.list.findIndex(b=>b.id===id)),false);
      }
      this.node('tag').textContent=tr('noCanvases');
    }catch(e){if(signal.aborted)return;this.node('tag').textContent=failure(e);}
    this.scene.classList.add('is-empty');
    this.requestUpdate();
  }
  private async show(index:number,swap=true){
    const n=this.list.length;
    if(!n)return;
    this.at=(index+n)%n;
    const b=this.current,mine=++this.turn;
    this.work=this.cache.get(b.id);
    this.requestUpdate();
    if(swap){
      const roll=this.node('roll');
      roll.classList.remove('is-swap');
      void roll.offsetWidth;
      roll.classList.add('is-swap');
    }
    this.stage.show(b,this.work);
    try{history.replaceState(history.state,'','#assets/film?canvas='+encodeURIComponent(b.id));}catch{/* Embedded previews may not allow rewriting the address. */}
    if(this.work)return;
    try{
      const work=await production(b.id,'used',this.events.signal);
      if(this.events.signal.aborted)return;
      // Store delayed results for a return visit, but never replace a newer answer.
      if(mine===this.turn||!this.cache.has(b.id))this.cache.set(b.id,work);
      if(mine!==this.turn)return;
      this.work=work;
      this.stage.show(b,work);
    }catch(e){if(mine===this.turn)this.stage.show(b,undefined,failure(e));}
  }
  private open(layer:Layer,take:Take='used'){
    this.request++;
    this.layer=layer;
    this.seen.add(layer);
    this.scene.classList.toggle('is-under',!!layer);
    this.stage.cover(!!layer);
    if(!layer)(this.shadowRoot?.activeElement as HTMLElement|null)?.blur();
    if(layer==='far')this.node('search').focus({preventScroll:true});
    this.take=take;
    this.fold=null;
    this.picked=undefined;
    this.requestUpdate();
    if(layer==='all'||layer==='section')void this.read();
  }
  private async read(more=false){
    const mine=++this.request,{signal}=this.events;
    const prior=more&&this.items||[];
    this.error='';
    if(!more){this.items=undefined;this.total=0;}
    this.requestUpdate();
    try{
      if(this.layer==='all'){
        if(!this.current)return;
        const work=this.take==='used'&&this.work||await production(this.current.id,this.take,signal);
        if(mine===this.request)this.items=work.items||[];
      }else{
        const data=await section(this.origin,prior.length,signal);
        if(mine!==this.request)return;
        this.items=prior.concat(data.items);
        this.total=data.total;
      }
    }catch(e){if(mine===this.request)this.error=failure(e);}
    if(mine===this.request)this.requestUpdate();
  }
  private display(list:FilmItem[]=[],at=-1){
    this.view=list;
    this.pos=at;
    this.stage.cover(at>=0||!!this.layer);
    this.requestUpdate();
  }
  private step(by:number){
    const n=this.view.length;
    if(n>1)this.display(this.view,(this.pos+by+n)%n);
  }
  private pick(key:string,range:boolean){
    const list=(this.items||[]).map(keyOf),at=list.indexOf(key),chosen=this.picked!,on=!chosen.has(key);
    const [a,b]=range&&this.anchor>=0?[Math.min(at,this.anchor),Math.max(at,this.anchor)]:[at,at];
    for(const one of list.slice(a,b+1))if(on)chosen.add(one);else chosen.delete(one);
    this.anchor=at;
    this.requestUpdate();
  }
  private choose(what:string){
    const items=this.items||[],chosen=this.picked;
    if(what==='delete'&&chosen)return this.files.open(false,items.filter(i=>chosen.has(keyOf(i))).map(i=>({kind:'image',assetId:i.assetId!,name:i.title||'',file:i.title})));
    this.picked=what==='stop'?undefined:new Set(what==='all'?items.map(keyOf):[]);
    this.anchor=-1;
    this.requestUpdate();
  }
  /** What was deleted leaves the section at once; a section with nothing left leaves the row of sections. */
  private gone(ids:string[]){
    const out=new Set(ids),before=this.items||[];
    this.items=before.filter(i=>!out.has(i.assetId||''));
    this.total-=before.length-this.items.length;
    this.sections={...this.sections,[this.origin]:this.total};
    this.picked=this.total?new Set():undefined;
    if(!this.total)this.open('far');else if(!this.items.length)void this.read();
    this.requestUpdate();
  }
  private hit(el:Element,shift=false){
    const b=el.closest<HTMLElement>('button'),d=b?.dataset||{},p=this.stage;
    if(d.lcStep)return this.step(Number(d.lcStep));
    if('lcClose'in d||el.matches('.lc-view-stage,.lc-view'))return this.display();
    if(el.closest('.lc-view'))return;
    if('lcBack'in d)return this.open('');
    if(d.lcTurn)return void this.show(this.at+Number(d.lcTurn));
    if(d.lcSeg)return p.seek(Number(d.lcSeg));
    if(d.lc==='sound')return p.sound();
    if(d.lcLayer)return this.open(d.lcLayer as Layer,'lcTakes'in d?'discarded':'used');
    if(d.lcCanvas){
      this.open('');
      return void this.show(this.list.findIndex(row=>row.id===d.lcCanvas));
    }
    if(d.lcOrder){
      const current=this.current;
      this.sort=order(d.lcOrder as Order);
      this.list.sort(ORDERS[this.sort]);
      this.at=Math.max(0,this.list.indexOf(current));
      return this.requestUpdate();
    }
    if(d.lcSection){this.origin=d.lcSection;return this.open('section');}
    if(d.lcState&&d.lcState!==this.take){this.take=d.lcState as Take;this.fold=null;return void this.read();}
    if('lcFold'in d){this.fold=d.lcFold?d.lcFold==='none'?'':d.lcFold:null;return this.requestUpdate();}
    if('lcMore'in d)return void this.read(true);
    if(d.lcPick)return this.choose(d.lcPick);
    if(d.lcOpen&&this.picked)return this.pick(d.lcOpen,shift);
    if(d.lcOpen){
      const list=this.layer==='section'?this.items||[]:this.layer&&this.take==='discarded'?tries(this.items||[]).find(row=>row.key===this.fold)?.rows||[]:this.layer?groups(this.items||[]).flatMap(g=>g.rows):p.ingredients();
      return this.display(list,list.findIndex(i=>keyOf(i)===d.lcOpen));
    }
    if(el.closest('[data-lc="film"]'))p.toggle();
  }
  private key(e:KeyboardEvent){
    const k=e.key;
    if(e.defaultPrevented||this.renderRoot.querySelector('dialog[open]'))return;
    if((e.composedPath()[0] as Element)?.matches?.('input,textarea,select')&&k!=='Escape')return;
    if(this.pos>=0){
      if(k==='Escape')this.display();
      if(k==='ArrowRight'||k==='ArrowLeft')this.step(k==='ArrowRight'?1:-1);
      return;
    }
    if(this.layer==='all'&&this.fold!==null&&k==='Escape'){this.fold=null;return this.requestUpdate();}
    if(this.picked&&k==='Escape')return this.choose('stop');
    if(this.layer){if(k==='Escape')this.open(this.layer==='section'?'far':'');return;}
    if(k==='ArrowDown'||k==='ArrowUp'){e.preventDefault();void this.show(this.at+(k==='ArrowDown'?1:-1));}
    else if(k==='ArrowRight'||k==='ArrowLeft')this.stage.move(k==='ArrowRight'?1:-1);
    else if(k===' '){e.preventDefault();this.stage.toggle();}
    else if(k.toLowerCase()==='m')this.stage.sound();
  }
  protected render(){
    const b=this.current,n=this.list.length,view=this.pos>=0;
    const near=(by:number)=>n>1?(by<0?'↑ ':'↓ ')+(this.list[(this.at+by+n)%n].name||tr('untitled')):'';
    const icon=(name:string)=>symbol(this.context.iconPath(name)),music=this.context.iconPath('music');
    return html`<section class="library-canvas is-waiting">
      <div class="lc-glow" data-lc="glow">
      </div>
      <div class="lc-veil">
      </div>
      <header class="lc-top">${libraryTitle(tr('crumb'),tr('far'),()=>this.open('far'),n?String(n):'','lc-crumb')}<span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc="far" data-lc-layer="far">${b?html`${tr('far')} <b>${n}</b>`:nothing}</button>
      <button type="button" class="lc-word" data-lc="all" data-lc-layer="all">${b?html`${tr('everything')} <b>${b.used}</b>`:nothing}</button>
      <a class="lc-go" data-lc="open" href=${b?'#director/film?board='+encodeURIComponent(b.id):'#director/film'}>${ARROW}${(tr('open'))}</a>
      </header>
      <div class="lc-roll" data-lc="roll">
      <button type="button" class="lc-near" data-lc="prev" data-lc-turn="-1">${near(-1)}</button>
      <h1 data-lc="title">${b?b.name||tr('untitled'):''}</h1>
      <p class="lc-facts" data-lc="facts">${b?facts(b):nothing}</p>
      <button type="button" class="lc-near" data-lc="next" data-lc-turn="1">${near(1)}</button>
      </div>
      <div class="lc-cut" data-lc="cut" hidden>
      <div class="lc-cut-num" data-lc="cutNum">
      </div>
      <div class="lc-cut-name" data-lc="cutName">
      </div>
      <div class="lc-cut-of" data-lc="cutOf">
      </div>
      </div>
      <svg class="lc-wires" data-lc="wires" aria-hidden="true">
      </svg>
      <div class="lc-film" data-lc="film">
      <span class="lc-tag" data-lc="tag">${(tr('loading'))}</span>
      <button type="button" class="lc-sound" data-lc="sound" aria-label="${(tr('sound'))}" aria-pressed="false">
      </button>
      <img class="lc-fade" data-lc="poster" alt="" draggable="false">
      <video class="lc-fade" data-lc="video" muted playsinline>
      </video>
      <span class="lc-big" aria-hidden="true">
      <i>${PLAY}</i>
      </span>
      </div>
      <div class="lc-made" data-lc="made">
      </div>
      <div class="lc-line" data-lc="line" hidden>
      <div class="lc-line-head" data-lc="lineHead">
      </div>
      <div class="lc-clock" data-lc="clock">
      </div>
      <div class="lc-track" data-lc="track">
      </div>
      <div class="lc-play" data-lc="play" hidden>
      </div>
      <div class="lc-tip" data-lc="tip">
      </div>
      </div>
      <footer class="lc-foot">
      <span>${(tr('hint_canvas'))}</span>
      <span>${(tr('hint_cut'))}</span>
      <span>${(tr('hint_pause'))}</span>
      <span class="lc-grow">
      </span>
      <button type="button" data-lc="takes" data-lc-layer="all" data-lc-takes>${b?.discarded?tr('takes',{n:b.discarded}):nothing}</button>
      </footer>
      <div class="lc-layer${this.layer==='far'?' is-open':''}" data-lc="farLayer" aria-hidden=${this.layer==='far'?nothing:'true'}>
      <div class="lc-layer-top">
      <h2>${(tr('title'))}</h2>
      <label class="lc-find">${icon('search')}<input type="search" data-lc="search" placeholder="${(tr('search'))}" aria-label="${(tr('search'))}">
      </label>
      <div class="lc-words" data-lc="orders">${sortOptions(this.sort)}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${(tr('back'))} ${icon('x')}</button>
      </div>
      <p class="lc-layer-say">${(tr('farSay'))}</p>
      <div data-lc="farBody">${this.seen.has('far')?wall(this.list,b,this.q,this.sections,this.context.iconPath('director-board')):nothing}</div>
      </div>
      <div class="lc-layer${this.layer==='all'?' is-open':''}" data-lc="allLayer" aria-hidden=${this.layer==='all'?nothing:'true'}>
      <div class="lc-layer-top">
      <h2 data-lc="allTitle">${b?.name||tr('untitled')}</h2>
      <div class="lc-words" data-lc="states">${b?states(b,this.take):nothing}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${(tr('back'))} ${icon('x')}</button>
      </div>
      <div data-lc="allBody">${this.layer!=='all'?nothing:this.take==='discarded'?folded(this.items,this.error,this.fold,this.from,music):bricks(this.items,this.error,this.from,music)}</div>
      </div>
      <div class="lc-layer${this.layer==='section'?' is-open':''}" data-lc="sectionLayer" aria-hidden=${this.layer==='section'?nothing:'true'}>
      <div class="lc-layer-top">
      <h2 data-lc="sectionTitle">${tr(SECTIONS.find(([k])=>k===this.origin)?.[1]||'other')}</h2>
      <span class="lc-grow">
      </span>
      ${this.layer==='section'?picking(this.items,this.picked):nothing}
      <button type="button" class="lc-word" data-lc-layer="far">${(tr('toCanvases'))}</button>
      <button type="button" class="lc-word" data-lc-back>${(tr('back'))} ${icon('x')}</button>
      </div>
      <div data-lc="sectionBody">${this.layer==='section'?bricks(this.items,this.error,this.from,music,this.total,this.picked):nothing}</div>
      </div>
      <div class="lc-view${view?' is-open':''}" data-lc="view" aria-hidden=${view?nothing:'true'}>${large(this.view,this.pos,this.from,icon)}</div>
      </section>${this.files.view()}`;
  }
}
customElements.define('awiw-library-film',FilmLibrary);
