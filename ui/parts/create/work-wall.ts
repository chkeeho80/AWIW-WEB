// The works of one Create or Edit screen as a wall: each is the picture (clip, sound) it made last, nearer the newer it is.
// It opens from where those pictures stand on the screen, in the strip at the left and in the middle, and folds back there.
import {LitElement,css,html,nothing,svg} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {koEn,getLocale} from '../../../shared/i18n.js';
import {renameInPlace} from '../../../shared/rename-in-place.js';
import {tabTitle} from '../../../shared/creation-text.js';
import {base,motionReduced} from '../base.ts';
import {zoomOf} from '../side-menu.ts';
import {soundShape} from '../../data/composer-works.ts';
import type {Face,Known} from '../../data/composer-works.ts';

export type WallWork={id:string;title:string;at:string;known?:Known};
export type WallHost={
  made(query:string):WallWork[];started(query:string):{id:string;text:string}[];current():string;blocked():boolean;
  /** Where a work stands on the screen under the wall, or nothing. */
  seat(id:string):DOMRect|undefined;
  open(id:string):Promise<unknown>;fresh():void;rename(id:string,title:string):unknown;remove(id:string,title:string):void;discard(id:string):void;
  trash?:{open:boolean;label:string;toggle():unknown;actions(id:string):unknown;error:string};
  /** Whether what is removed can still be brought back from the trash. */
  kept:boolean;newName:string;listing:boolean;
};
type Tile={id:string;work?:WallWork;ratio:number};
type Seat={x:number;y:number;w:number;h:number;o:number;b:number;z?:number};
const NEW='',ROWS=5,k=koEn;
const same=(a:Date,b:Date)=>a.toDateString()===b.toDateString();
function when(value:string){
  const at=new Date(value),now=new Date();
  if(!Number.isFinite(at.getTime()))return '';
  if(now.getTime()-at.getTime()<600000)return k('방금','Just now');
  if(same(at,now))return k('오늘','Today');
  if(same(at,new Date(now.getTime()-86400000)))return k('어제','Yesterday');
  return at.toLocaleDateString(getLocale()==='ko'?'ko-KR':'en-US',{month:'long',day:'numeric',...at.getFullYear()===now.getFullYear()?{}:{year:'numeric'}});
}
/** What a work is shown as, wherever it stands small: the picture, the first scene, or the shape of the sound. */
export function workFace(face?:Face,shown=true){
  if(!face)return html`<i class="no-face" aria-hidden="true"></i>`;
  return face.media==='audio'?html`<awiw-sound-shape .url=${face.wave||''}></awiw-sound-shape>`:
    face.media==='video'&&!face.thumb?html`<video class="still" src=${face.url} muted playsinline preload="metadata" ?data-on=${shown}></video>`:
    html`<img class="still" src=${face.thumb||face.url} alt="" loading="lazy" decoding="async" ?data-on=${shown}>`;
}
class SoundShape extends LitElement{
  static properties={url:{attribute:false},at:{attribute:false}};
  declare url:string;declare at:number;
  private peaks:number[]=[];
  constructor(){super();this.url='';this.at=-1}
  static styles=[base,css`
    :host {display:block;width:100%;height:100%;background:var(--wall-sound)}
    svg {display:block;width:100%;height:100%}
    rect {transition:opacity var(--duration-fast)}
  `];
  protected willUpdate(changed:Map<string,unknown>){
    if(!changed.has('url')||!this.url)return;
    const url=this.url;this.peaks=[];
    this.style.color=`hsl(${[...url].reduce((sum,char)=>(sum*31+char.charCodeAt(0))%360,7)} 62% 70%)`;
    soundShape(url).then(peaks=>{if(url===this.url){this.peaks=peaks;this.requestUpdate()}}).catch(()=>{});
  }
  protected render(){
    const n=this.peaks.length;
    return html`<svg viewBox="0 0 ${Math.max(1,n)*4} 100" preserveAspectRatio="none" fill="currentColor">${this.peaks.map((peak,i)=>{
      const high=5+peak*62;return svg`<rect x=${i*4+1} width="2" rx="1" y=${50-high/2} height=${high} opacity=${this.at<0?.45+.5*peak:i/n<this.at?1:.3}></rect>`})}</svg>`;
  }
}
customElements.define('awiw-sound-shape',SoundShape);

class WorkWall extends LitElement{
  static properties={host:{attribute:false},stamp:{attribute:false}};
  declare host:WallHost;declare stamp:unknown;
  private shown=false;
  private query='';
  private hot?:string;
  private turn=0;
  private heard=-1;
  private at=0;
  private aim=0;
  private tiles:Tile[]=[];
  private seats=new Map<string,Seat>();
  private frame=0;
  private last=0;
  /** The work that was pressed: it grows into the open one. A new work has nothing to grow into. */
  private chosen?:string;
  private quietUntil=0;
  private leave?:number;
  private flip?:number;
  private closing?:number;
  private from?:HTMLElement|null;
  get open(){return this.shown}
  constructor(){super();this.stamp=0}
  disconnectedCallback(){super.disconnectedCallback();this.stop();cancelAnimationFrame(this.frame);this.frame=0;clearTimeout(this.closing)}
  show(on=!this.shown){
    if(on===this.shown)return;
    clearTimeout(this.closing);this.settle();this.shown=on;this.quietUntil=performance.now()+(on?450:0);
    if(on){
      this.from=(this.getRootNode() as ShadowRoot).activeElement as HTMLElement|null;
      this.query='';this.at=this.aim=0;this.chosen=undefined;this.seats.clear();this.setAttribute('data-open','');
    }else{
      this.removeAttribute('data-open');
      // The pictures are on their way back; the wall is taken down once they have arrived.
      this.closing=window.setTimeout(()=>{this.seats.clear();this.tiles=[];this.requestUpdate()},motionReduced()?0:900);
      if(!this.chosen)this.from?.focus();
    }
    for(const other of this.parentElement?.children||[])if(other!==this&&!other.classList.contains('work-bar'))(other as HTMLElement).inert=on;
    this.dispatchEvent(new CustomEvent('awiw-wall',{detail:on}));
    this.requestUpdate();void this.updateComplete.then(()=>{this.wake();if(on)this.renderRoot.querySelector<HTMLElement>('.pic')?.focus({preventScroll:true})});
  }
  private get columns(){return this.offsetWidth<900?3:ROWS}
  private get lastRow(){return Math.max(0,Math.ceil(this.tiles.length/this.columns)-1)}
  private get size(){const wide=this.columns===3?1160:1920;return Math.min(this.offsetWidth/wide,this.offsetHeight/1080)}
  protected willUpdate(){
    if(!this.shown||!this.host)return;
    const made=this.host.made(this.query),plus=!this.query.trim()&&!this.host.trash?.open;
    this.tiles=[...plus?[{id:NEW,ratio:1}]:[],...made.map(work=>{
      const face=work.known?.faces[0];
      return {id:work.id,work,ratio:!face||face.media==='audio'?1.25:Math.min(2.4,Math.max(.5,(face.width||1)/(face.height||1)))};
    })];
    this.aim=Math.min(this.aim,this.lastRow);
    if(this.hot!==undefined&&!this.tiles.some(tile=>tile.id===this.hot))this.settle();
  }
  protected updated(){this.wake()}
  private wake(){if(!this.frame&&(this.shown||this.seats.size)){this.last=performance.now();this.frame=requestAnimationFrame(this.step)}}
  /** Its place on the wall. Rows go back in the distance; the row in front of the eye has gone past. */
  private place(i:number,ratio:number):Seat{
    const n=this.columns,row=Math.floor(i/n),z=row-this.at,c=i%n-(n-1)/2,u=this.size,W=this.offsetWidth,H=this.offsetHeight;
    const near=1/(1+.55*Math.max(z,-.9)),back=Math.min(1,Math.max(0,z));
    let h=300*near,w=h*Math.min(ratio,1);if(ratio>1)h=w/ratio;
    const y=z<0?672-z*560:672-282*z+29*z*z;
    return {x:W/2+(15+(c*336+(row%2?70:-20)*back)*near**.62)*u,y:H-(1080-y)*u,w:w*u,h:h*u,z,
      o:z<-.15?Math.max(0,1+(z+.15)*3):z>3.4?0:Math.max(.12,1-z*.17),b:Math.max(.42,1-z*.17)};
  }
  private outside(id:string):Seat|undefined{
    const box=this.host.seat(id);if(!box?.width)return;
    const own=this.getBoundingClientRect(),zoom=zoomOf(this);
    let w=box.width/zoom,h=box.height/zoom;
    return {x:(box.left-own.left)/zoom+w/2,y:(box.top-own.top)/zoom+h/2,w,h,o:1,b:1};
  }
  private target(tile:Tile,i:number):Seat{
    if(this.shown){
      const seat=this.place(i,tile.ratio);
      if(this.hot===undefined)return seat;
      if(this.hot===tile.id){
        const grow=Math.max(1.1,318*this.size/seat.h),h=seat.h*grow;
        return {...seat,w:seat.w*grow,h,o:1,b:1,y:Math.max(h/2+76*this.size,seat.y)};
      }
      return {...seat,b:seat.b*(Math.floor(this.tiles.findIndex(one=>one.id===this.hot)/this.columns)-this.at>.4?.24:.45)};
    }
    if(tile.id===this.chosen){
      const h=Math.min(this.offsetHeight*.57,this.offsetWidth*.47/tile.ratio);
      return {x:this.offsetWidth/2,y:this.offsetHeight*.37,w:h*tile.ratio,h,o:1,b:1};
    }
    const now=this.seats.get(tile.id);
    return this.outside(tile.id)||{...now||this.place(i,tile.ratio),o:0};
  }
  private step=(now:number)=>{
    const dt=Math.min(40,now-this.last)/16.7,still=motionReduced();this.last=now;
    const lag=(keep:number)=>still?1:1-keep**dt;
    this.at+=(this.aim-this.at)*lag(.86);if(Math.abs(this.aim-this.at)<.001)this.at=this.aim;
    let moving=this.at!==this.aim;
    for(const element of this.renderRoot.querySelectorAll<HTMLElement>('.tile')){
      const id=element.dataset.id!,i=this.tiles.findIndex(tile=>tile.id===id),tile=this.tiles[i];if(!tile)continue;
      const to=this.target(tile,i);
      let seat=this.seats.get(id);
      if(!seat){
        // First seen: from its place on the screen while the wall opens, else from a little behind its own.
        seat=(now<this.quietUntil&&this.outside(id))||{...to,y:to.y+(still?0:30),o:0,b:.3};
        this.seats.set(id,seat);
      }
      const part=lag(this.shown?.875-i%5*.006:.86);
      for(const key of ['x','y','w','h','o','b'] as const){const gap=to[key]-seat[key];if(Math.abs(gap)>(key==='o'||key==='b'?.004:.2)){seat[key]+=gap*part;moving=true}else seat[key]=to[key]}
      seat.z=to.z;
      const s=element.style,front=this.shown&&(to.z??9)<.35&&(to.z??9)>-.3;
      s.width=seat.w+'px';s.height=seat.h+'px';s.translate=`${seat.x-seat.w/2}px ${seat.y-seat.h/2}px`;
      s.opacity=String(seat.o);s.visibility=seat.o<.02?'hidden':'visible';s.setProperty('--dim',String(seat.b));
      s.pointerEvents=this.shown&&seat.o>.3?'auto':'none';
      s.setProperty('--depth',String(this.hot===id?45:30-Math.round((to.z??4)*4)));
      s.setProperty('--said',this.shown&&(this.hot===id||this.hot===undefined&&front)?'1':front?'.25':'0');
    }
    this.frame=moving?requestAnimationFrame(this.step):0;
  };
  private warm(id:string){
    clearTimeout(this.leave);
    if(!this.shown||Math.abs(this.aim-this.at)>.02||this.hot===id||performance.now()<this.quietUntil)return;
    this.settle();this.hot=id;this.turn=0;
    const face=this.tiles.find(tile=>tile.id===id)?.work?.known?.faces||[];
    if(face.length>1&&face[0].media==='image'&&!motionReduced())this.flip=window.setInterval(()=>{this.turn=(this.turn+1)%face.length;this.requestUpdate()},1000);
    if(face[0]?.media==='audio')this.flip=window.setTimeout(()=>this.hear(face[0].url),220);
    this.requestUpdate();
  }
  private audio?:HTMLAudioElement;
  private hear(url:string){
    const audio=this.audio=new Audio(url);
    audio.ontimeupdate=()=>{this.heard=audio.duration?audio.currentTime/audio.duration:0;this.requestUpdate()};
    void audio.play().catch(()=>{});
  }
  private stop(){clearInterval(this.flip);clearTimeout(this.flip);this.audio?.pause();this.audio=undefined;this.heard=-1}
  private settle(){clearTimeout(this.leave);this.stop();if(this.hot!==undefined){this.hot=undefined;this.requestUpdate()}}
  private cool=()=>{clearTimeout(this.leave);this.leave=window.setTimeout(()=>{if(!this.renderRoot.querySelector('.cwb-rename'))this.settle()},160)};
  private async choose(id:string){
    if(performance.now()<this.quietUntil||this.host.blocked()||this.host.trash?.open&&id!==NEW)return;
    if(id===NEW){this.show(false);this.host.fresh();return}
    this.settle();this.chosen=id;
    if(id===this.host.current()||await this.host.open(id)){this.show(false);return}
    this.chosen=undefined;
  }
  private wheel=(event:WheelEvent)=>{
    const line=(event.target as Element).closest<HTMLElement>('.left');
    event.preventDefault();
    if(line){line.querySelector('div')!.scrollLeft+=event.deltaY;return}
    this.settle();this.aim=Math.max(0,Math.min(this.lastRow,this.aim+Math.sign(event.deltaY)));this.requestUpdate();
  };
  private key=(event:KeyboardEvent)=>{
    if(event.isComposing)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(this.query){this.query='';this.requestUpdate()}else this.show(false);return}
    const by={ArrowLeft:-1,ArrowRight:1,ArrowUp:this.columns,ArrowDown:-this.columns}[event.key];
    const id=(event.target as HTMLElement).closest<HTMLElement>('.tile')?.dataset.id;
    if(!by||id===undefined||(event.target as Element).matches('input'))return;
    event.preventDefault();
    const to=this.tiles.findIndex(tile=>tile.id===id)+by;if(!this.tiles[to])return;
    this.aim=Math.floor(to/this.columns);this.requestUpdate();
    void this.updateComplete.then(()=>this.renderRoot.querySelector<HTMLElement>(`.tile[data-id="${this.tiles[to].id}"] .pic`)?.focus({preventScroll:true}));
  };
  private name(id:string,title:string,event:Event){
    const label=(event.currentTarget as Element).closest('.tile')!.querySelector<HTMLElement>('.name');
    renameInPlace(label,{value:title,label:k('이름','Name'),onKeep:next=>void this.host.rename(id,next)});
  }
  private tile({id,work}:Tile){
    if(!work)return html`<div class="tile" data-id=${NEW} @pointerenter=${()=>this.warm(id)} @pointerleave=${this.cool}>
      <button class="pic sheet" @click=${()=>this.choose(id)}><b><em>＋</em>${this.host.newName}</b></button></div>`;
    const {faces=[],count=0}=work.known||{},hot=this.hot===id,first=faces[0],title=tabTitle(work.title),trash=this.host.trash?.open?this.host.trash:undefined;
    const made=count>1?first?.media==='image'?k(`${count}장`,`${count} pictures`):k(`${count}개`,`${count} takes`):'';
    return html`<div class="tile" data-id=${id} ?data-hot=${hot} @pointerenter=${()=>this.warm(id)} @pointerleave=${this.cool}>
      ${faces.length>1&&first.media!=='audio'?html`<i class="behind">${workFace(faces[1])}</i>`:nothing}
      <button class="pic" aria-label=${title} aria-current=${id===this.host.current()?'true':nothing} @focus=${()=>this.warm(id)} @click=${()=>this.choose(id)}>
        ${first?.media==='audio'?html`<awiw-sound-shape .url=${first.wave||''} .at=${hot?this.heard:-1}></awiw-sound-shape>`:
          first?.media==='video'?html`${workFace(first)}${hot?html`<video src=${first.url} muted loop autoplay playsinline></video>`:nothing}`:
          faces.length?(hot?faces:faces.slice(0,1)).map((face,n)=>workFace(face,n===(hot?this.turn:0))):html`${workFace()}${work.known&&!work.known.waiting?html`<b class="bare">${k('남은 결과 없음','No result left')}</b>`:nothing}`}</button>
      <p><span class="name">${title}</span><small>${[when(work.at),made].filter(Boolean).join(' · ')}</small>
        <span class="acts">${trash?trash.actions(id):html`<button @click=${()=>this.choose(id)}>${k('열기','Open')}</button>
          <button @click=${(e:Event)=>this.name(id,title,e)}>${k('이름 바꾸기','Rename')}</button>
          <button @click=${()=>{this.settle();this.host.remove(id,title)}}>${this.host.kept?k('휴지통으로','Move to trash'):k('지우기','Delete')}</button>`}</span></p></div>`;
  }
  protected render(){
    if(!this.host||!this.shown&&!this.seats.size)return nothing;
    const {host}=this,n=this.columns,from=(Math.floor(this.aim)-2)*n,to=(Math.floor(this.aim)+6)*n;
    const left=this.shown&&!host.trash?.open?host.started(this.query):[];
    return html`<div class="ground"></div>
      <div class="field" @wheel=${this.wheel} @keydown=${this.key}>
        ${repeat(this.tiles.slice(Math.max(0,from),to),tile=>tile.id,tile=>this.tile(tile))}
        ${this.tiles.length||host.listing?nothing:html`<p class="none">${this.query.trim()?k('찾는 작업이 없어요','No work matches this'):k('비어 있어요','Nothing here')}</p>`}
        ${host.trash?.error?html`<p class="none" role="alert">${host.trash.error}</p>`:nothing}
        <header>${host.trash?html`<button class="switch" ?disabled=${host.blocked()} @click=${()=>{this.settle();this.aim=0;void host.trash!.toggle()}}>${host.trash.label}</button>`:nothing}
          <input type="search" .value=${this.query} placeholder=${k('이름이나 쓴 글로 찾기','Find by name or words')} aria-label=${k('작업 찾기','Find a work')}
            @input=${(e:Event)=>{this.query=(e.target as HTMLInputElement).value;this.aim=0;this.settle();this.requestUpdate()}}></header>
        ${left.length?html`<section class="left"><h4>${k(`쓰다 만 글 ${left.length}`,`${left.length} left unfinished`)}</h4><div>${left.map(({id,text})=>html`<span>
          <button title=${text} ?disabled=${host.blocked()} @click=${()=>this.choose(id)}>${text}</button><button @click=${()=>host.discard(id)}>${k('버리기','Discard')}</button></span>`)}</div></section>`:nothing}
      </div>`;
  }
  static styles=[base,css`
    :host {position:absolute;inset:0;z-index:var(--layer-work-wall);overflow:hidden;pointer-events:none;color:var(--create-paper)}
    :host([data-open]) {pointer-events:auto}
    button {all:unset;box-sizing:border-box;cursor:pointer}
    button:focus-visible {outline:var(--focus-outline);outline-offset:var(--focus-gap)}
    button:disabled {cursor:default}
    .ground {position:absolute;inset:0;background:var(--wall-light),var(--create-surface);opacity:0;transition:opacity var(--duration-slow) var(--ease-motion)}
    :host([data-open]) .ground {opacity:1}
    .field {position:absolute;inset:0}
    .tile {position:absolute;left:0;top:0;z-index:var(--depth)}
    .pic,.behind {position:absolute;inset:0;border-radius:var(--radius-10);overflow:hidden;background:var(--create-panel);filter:brightness(var(--dim,1))}
    .pic {box-shadow:var(--shadow-create-dock)}
    :is(.pic,.behind) :is(img,video) {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .pic .still:not([data-on]) {opacity:0}
    .sheet {background:var(--wall-sheet)}
    .bare {position:absolute;inset:0;display:grid;place-content:center;font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-dim);opacity:var(--said,0)}
    .behind {opacity:0;filter:brightness(calc(var(--dim,1) * .5))}
    :host([data-open]) .behind {opacity:1;translate:5% -4%;rotate:2.4deg}
    :host([data-open]) [data-hot] .behind {translate:12% -7%;rotate:5deg}
    .sheet b {position:absolute;inset:0;display:grid;place-content:center;text-align:center;font-size:var(--font-size-20);font-weight:var(--weight-bold);opacity:0}
    :host([data-open]) .sheet b {opacity:1}
    .sheet em {font-style:normal;font-size:var(--font-size-28);font-weight:var(--weight-regular);line-height:1}
    .tile>p {position:absolute;left:2px;top:calc(100% + 13px);width:calc(100% + 6px);margin:0;opacity:var(--said,0);font-size:var(--font-size-16);font-weight:var(--weight-medium);line-height:1.4}
    .tile:not([data-hot])>p {pointer-events:none}
    .name,.tile small {display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    [data-hot]>p {min-width:230px}
    .tile small {margin-top:2px;font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-muted)}
    .acts {display:flex;gap:20px;padding-top:9px;opacity:0;white-space:nowrap;font-size:var(--font-size-14-5)}
    [data-hot] .acts {opacity:1}
    .acts button {color:var(--create-muted)}
    .acts button:first-child {color:var(--color-accent)}
    .acts button:hover {color:var(--create-paper)}
    .cwb-rename {all:unset;box-sizing:border-box;width:100%;height:32px;padding:0 12px;border-radius:var(--radius-8);background:var(--create-line)}
    header {position:absolute;z-index:var(--layer-9);top:16px;right:max(70px,3.6%);display:flex;align-items:center;gap:22px;opacity:0;translate:0 -8px}
    header input {all:unset;box-sizing:border-box;width:min(300px,30vw);height:42px;padding:0 18px;border-radius:var(--radius-12);background:var(--create-line);font-size:var(--font-size-15);font-weight:var(--weight-medium)}
    header input::placeholder {color:var(--create-muted)}
    header input:focus-visible {outline:1px solid var(--color-accent)}
    header input::-webkit-search-cancel-button {filter:grayscale(1)}
    .switch {font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-muted)}
    .switch:hover {color:var(--create-paper)}
    .left {position:absolute;z-index:var(--layer-9);left:max(150px,7.8%);right:max(150px,7.8%);bottom:40px;display:flex;align-items:baseline;gap:34px;opacity:0;translate:0 24px}
    .left h4 {flex:none;margin:0;font-size:var(--font-size-15);font-weight:var(--weight-medium);color:var(--create-muted)}
    .left div {display:flex;gap:42px;flex:1;min-width:0;overflow:auto hidden;scrollbar-width:none;padding:4px 40px 4px 0;mask:linear-gradient(90deg,var(--create-paper) calc(100% - 90px),transparent)}
    .left span {flex:none;display:flex;align-items:baseline;gap:10px}
    .left button {white-space:nowrap}
    .left button:first-child {max-width:380px;overflow:hidden;text-overflow:ellipsis;font-size:var(--font-size-21);font-weight:var(--weight-medium);color:var(--create-muted)}
    .left button:first-child:hover {color:var(--create-paper)}
    .left button+button {font-size:var(--font-size-create-body);color:var(--create-muted);opacity:0}
    .left span:is(:hover,:focus-within) button+button {opacity:1}
    :host([data-open]) :is(header,.left) {opacity:1;translate:0 0}
    .none {position:absolute;inset:44% 0 auto;margin:0;text-align:center;font-size:var(--font-size-18);color:var(--create-muted)}
    @media (max-height:760px) {.left {bottom:18px}}
    @container style(--motion:full) {
      .pic img {transition:opacity .55s}
      :host([data-open]) .sheet b {transition:opacity .3s .22s}
      .behind {transition:translate .6s var(--ease-motion),rotate .6s var(--ease-motion),opacity .6s}
      .tile>p {transition:opacity .25s}
      .acts,.left button {transition:opacity .25s,color .2s}
      header,.left {transition:opacity .4s,translate .55s var(--ease-motion)}
      :host([data-open]) .left {transition-delay:.25s}
    }
  `];
}
customElements.define('awiw-work-wall',WorkWall);
export type {WorkWall};
