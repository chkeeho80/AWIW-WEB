import {html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {repeat} from 'lit/directives/repeat.js';
import {koEn as k} from '../../../shared/i18n.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {clock} from '../../../shared/motion-authoring.js';
import {STOCK_MOVES,stockKey} from '../../../shared/motion-stock.js';
import {motionReduced} from '../../parts/base.ts';
import {wordDial} from '../../parts/create/word-dial.ts';
import type {Hit,Stock,MotionSession} from '../../data/create-motion.ts';
import {link} from './stage.ts';

type Row=[id:string,ko:string,en:string];
const MOVES:Record<string,[ko:string,en:string,helpKo:string,helpEn:string]>={
  dance:['춤추는','dancing','아무 춤이나','Any dance'],
  street:['스트리트 댄스 추는','street dancing','힙합, 브레이크댄스','Hip hop, breakdance'],
  modern:['현대무용 하는','doing modern dance','길고 부드러운 동작','Long, soft movement'],
  ballet:['발레하는','doing ballet','선이 고운 동작','Clean lines'],
  walk:['걷는','walking','걸음걸이만 옮길 때','Only the way of walking'],
  run:['달리는','running','뛰고 멈추기','Running and stopping'],
  workout:['운동하는','working out','스쿼트, 스트레칭','Squats, stretches'],
  boxing:['권투하는','boxing','주먹과 발놀림','Punches and footwork'],
  martial:['무술 하는','doing martial arts','발차기와 품새','Kicks and forms'],
  yoga:['요가하는','doing yoga','천천히 이어지는 자세','Slow, joined poses'],
  skate:['스케이트 타는','skating','보드와 롤러','Boards and rollers'],
  gymnast:['체조하는','doing gymnastics','구르고 도는 큰 동작','Rolls and turns'],
};
const WHO:Row[]=[['solo','혼자','one person'],['any','몇 명이든','anyone']];
const SHAPE:Row[]=[['','어떤 모양이든','Any shape'],['vertical','세로로 찍은','Filmed upright'],['horizontal','가로로 찍은','Filmed wide']];
const LONG:Row[]=[['','길이 상관없이','any length'],['short','15초 안쪽','under 15 s'],['mid','15초에서 1분','15 s to 1 min'],['long','1분 넘는','over 1 min']];
const MENU=64,TOP=64,UNDER=92,MOST_VIDEOS=10;

type Cell={hit:Hit;key:string;wide:number;light:number;x:number;y:number;w:number;h:number;row:number;ready:boolean;lit:number;el?:HTMLElement};
/** Cells differ in width so the wall does not become a grid; the one under the hand opens to its whole picture. */
const ratio=(hit:Hit)=>(hit.width||16)/(hit.height||9);
const cut=(hit:Hit)=>Math.min(1.78,ratio(hit))*(ratio(hit)>1?.58+(parseInt(hit.id.slice(-2),36)*37%100)/100*.42:1);
const ease=(now:number,to:number,part:number,dt:number)=>motionReduced()?to:now+(to-now)*(1-Math.pow(1-part,dt*60));

/** Looking for a movement: the stage becomes a dark floor of clips, and the light in the person's hand wakes the ones it falls on. */
export class MotionFind{
  /** What is unfolded above the sentence: the movements, or the sites. */
  open:''|'moves'|'sites'='';
  private shown:'moves'|'sites'='moves';
  private writing=false;
  private site='';
  /** What the clip goes by from here on: the movement that was looked for, not the site's list of words. */
  private called(){const p=this.s.state.picker!,move=MOVES[p.move];return p.own||k(move[0]+' 영상',move[1][0].toUpperCase()+move[1].slice(1))}
  private cells:Cell[]=[];
  /** What the app's side menu covers of the stage; a narrow window already stands beside it. */
  private left=MENU;
  private rows=0;
  private grown:number[]=[];
  private start=0;
  private hand={x:0,y:0,on:false,at:-1e4};
  private lamp={x:0,y:0};
  private focus=-1;
  private keyboard=false;
  private sliding=false;
  private scroll=0;
  private scrollTo=0;
  private size='';
  private box={x:0,y:0,w:0,h:0};
  private last=0;
  private asked=0;
  private loop=0;
  private wait=0;
  private root:ShadowRoot;
  private s:MotionSession;
  constructor(root:ShadowRoot,s:MotionSession){this.root=root;this.s=s}
  private get p(){return this.s.state.picker as Stock|undefined}
  private get picked(){const key=this.p?.chosen;return key?this.cells.find(cell=>cell.key===key):undefined}
  private el=<T extends HTMLElement>(what:string)=>this.root.querySelector<T>('.find '+what);
  private url(hit:Hit,what:string){return this.s.project.route('stock/'+encodeURIComponent(hit.site)+'/'+encodeURIComponent(hit.id)+'/'+what)}

  async begin(){
    this.open='';this.writing=!!this.p?.own;
    const ready=this.s.project.openStock();
    requestAnimationFrame(()=>this.root.querySelector<HTMLElement>('.find')?.focus({preventScroll:true}));
    await ready;
    // A first visit has no site to ask yet: the way to connect one stands open.
    if(this.p&&!this.p.sites?.some(site=>site.configured)){this.show('sites')}
  }
  reset(){clearTimeout(this.wait);cancelAnimationFrame(this.loop);this.loop=0;this.cells=[];this.rows=0;this.grown=[];this.open='';this.site='';this.sliding=this.keyboard=false}
  private leave=()=>{clearTimeout(this.wait);this.open='';this.s.project.closePicker()};
  private show(what:'moves'|'sites'){this.open=this.open===what?'':what;if(this.open)this.shown=what;this.s.update()}
  /** Keys heard on the screen while looking. */
  key(e:KeyboardEvent){
    if(!this.p||this.p.importing)return;
    if(e.key==='Escape'){
      if(this.open){this.open='';this.s.update()}
      else if(this.picked)this.unpick();
      else this.leave();
      return;
    }
    const by=({ArrowLeft:-1,ArrowRight:1} as Record<string,number>)[e.key];
    if(by&&this.picked&&!(e.composedPath()[0] as Element).closest('input,[role=slider],.dial'))this.step(by);
  }
  private ask(change:Partial<Stock>,later=0){
    Object.assign(this.p!,change);this.s.update();clearTimeout(this.wait);
    this.wait=window.setTimeout(()=>{if(this.p)void this.s.project.stockSearch()},later);
  }
  /** Conditions are not asked again: what came is sifted where it stands. */
  private sift(change:Partial<Stock>){Object.assign(this.p!,change,{chosen:''});this.scrollTo=0;this.s.update()}

  private pick(cell:Cell){
    if(this.p!.importing)return;
    this.box={x:cell.x,y:cell.y,w:cell.w,h:cell.h};
    // It is followed from the very moment that was pressed.
    this.start=this.within(cell.hit,cell.el?.querySelector('video')?.currentTime||0);
    this.open='';this.p!.chosen=cell.key;this.s.update();
    this.root.querySelector<HTMLElement>('.find')?.focus({preventScroll:true});
  }
  private unpick=()=>{
    if(this.p!.importing)return;
    this.p!.chosen='';this.s.update();
    this.root.querySelector<HTMLElement>('.find')?.focus({preventScroll:true});
  };
  private step(by:number){
    if(this.p!.importing)return;
    const at=this.cells.indexOf(this.picked!);this.start=0;
    this.p!.chosen=this.cells[(at+by+this.cells.length)%this.cells.length].key;this.s.update();
  }
  private used(hit:Hit){return Math.min(this.s.project.usedSeconds(this.s.state.draft.seconds),hit.duration)}
  private within(hit:Hit,at:number){return Math.max(0,Math.min(hit.duration-this.used(hit),Math.round(at*10)/10))}
  private move(at:number){const hit=this.picked!.hit;this.start=this.within(hit,at);const v=this.el<HTMLVideoElement>('.big video');if(v)v.currentTime=this.start;this.s.update()}
  private slide=(e:PointerEvent)=>{
    const line=e.currentTarget as HTMLElement,hit=this.picked!.hit;
    if(this.p!.importing)return;
    const go=(m:PointerEvent)=>{const r=line.getBoundingClientRect();this.move((m.clientX-r.left)/r.width*hit.duration-this.used(hit)/2)};
    const end=()=>{this.sliding=false;line.removeEventListener('pointermove',go)};
    this.sliding=true;line.setPointerCapture(e.pointerId);line.addEventListener('pointermove',go);
    for(const name of ['pointerup','pointercancel'])line.addEventListener(name,end,{once:true});
    go(e);
  };
  /** The movement flies into its word of the sentence and the stage is the stage again. */
  private use=async()=>{
    const hit=this.picked?.hit,big=this.el('.big')?.getBoundingClientRect();if(!hit||!big)return;
    await this.s.project.useHit(this.start,this.called());
    if(this.p||this.s.state.ref?.source?.id!==hit.id)return;
    await this.s.update();
    const main=this.root.querySelector('main')!,slot=this.root.querySelector('[data-slot=ref] .pic')?.getBoundingClientRect();
    if(!slot||motionReduced())return;
    const m=main.getBoundingClientRect(),scale=m.width/main.offsetWidth,fly=document.createElement('img');
    fly.className='fly';fly.alt='';fly.src=this.url(hit,'thumb');main.append(fly);
    const at=(r:DOMRect)=>({left:(r.left-m.left)/scale+'px',top:(r.top-m.top)/scale+'px',width:r.width/scale+'px',height:r.height/scale+'px'});
    fly.animate([at(big),{...at(slot),opacity:.6}],{duration:720,easing:'cubic-bezier(.5,0,.15,1)'}).onfinish=()=>fly.remove();
  };

  private sync(){
    const items=this.s.project.stockShown() as Hit[],old=new Map(this.cells.map(cell=>[cell.key,cell]));
    if(items.length===this.cells.length&&items.every((hit,i)=>stockKey(hit)===this.cells[i].key))return;
    this.cells=items.map(hit=>old.get(stockKey(hit))??{hit,key:stockKey(hit),wide:0,light:0,x:0,y:0,w:0,h:0,row:0,ready:false,lit:0});
    this.focus=-1;this.size='';
  }
  /** After the screen has drawn. */
  update(){
    if(!this.p){if(this.loop)this.reset();return}
    const drawn=new Map([...this.root.querySelectorAll<HTMLElement>('.find [data-hit]')].map(el=>[el.dataset.hit,el]));
    for(const cell of this.cells)cell.el=drawn.get(cell.key);
    if(this.loop)return;
    const tick=(ms:number)=>{this.loop=requestAnimationFrame(tick);const dt=Math.min(.05,(ms-this.last)/1000);this.last=ms;this.frame(dt,ms/1000)};
    this.loop=requestAnimationFrame(tick);
  }
  private lay(W:number,H:number){
    const tall=Math.max(130,H/3.25),sum=this.cells.reduce((all,cell)=>all+cut(cell.hit),0),rows=Math.max(1,Math.round(sum*tall/W));
    let row=0,here=0;
    for(const cell of this.cells){const wide=cut(cell.hit);if(here+wide/2>sum/rows&&row<rows-1){row++;here=0}cell.row=row;here+=wide}
    this.rows=this.cells.length?row+1:0;this.grown=Array.from({length:this.rows},(_,i)=>this.grown[i]??1);
  }
  private frame(dt:number,t:number){
    const floor=this.el('.floor'),H=floor?.clientHeight||0;if(!floor||floor.clientWidth<160||H<40)return;
    const size=floor.clientWidth+'x'+H,fresh=size!==this.size;
    if(fresh){
      this.size=size;const r=floor.getBoundingClientRect();
      this.left=Math.max(0,MENU-r.left/(r.width/floor.offsetWidth));floor.parentElement!.style.setProperty('--left',this.left+'px');
    }
    const W=floor.clientWidth-this.left;if(fresh)this.lay(W,H);
    const picked=this.picked,hand=this.hand.on&&!picked,alone=!hand&&t*1000-this.hand.at>900;
    // Left alone, the light wanders by itself; with motion turned down it rests in the middle.
    const sway=motionReduced()?0:1,x=alone?this.left+W*(.5+sway*.36*Math.sin(t*.31)):this.hand.x,y=alone?H*(.48+sway*(this.rows<2?.08:.3)*Math.sin(t*.47+1)):this.hand.y;
    this.lamp.x=ease(this.lamp.x,x,alone?.03:.16,dt);this.lamp.y=ease(this.lamp.y,y,alone?.03:.16,dt);
    const pool=this.el('.pool');if(pool)pool.style.translate=this.lamp.x+'px '+this.lamp.y+'px';
    if(!this.rows)return;
    // The cell under the hand and its row grow. A grown cell always holds the hand, so it never fights its neighbours.
    const holds=(cell?:Cell)=>!!cell&&this.hand.x>=cell.x&&this.hand.x<cell.x+cell.w&&this.hand.y>=cell.y&&this.hand.y<cell.y+cell.h;
    if(hand){if(!holds(this.cells[this.focus])){const at=this.cells.findIndex(holds);if(at>=0)this.focus=at}}
    else if(!picked&&!this.keyboard)this.focus=-1;
    this.arrange(this.cells[this.focus],W,H,dt);
    this.light(this.cells[this.focus],Math.min(W,1500)*.24,H,dt,t);
    if(picked)this.enlarge(picked,W,H,dt);
  }
  private arrange(lit:Cell|undefined,W:number,H:number,dt:number){
    // A few clips do not fill the stage by force: they stand in the middle, large enough to see and not cut through the person.
    const full=this.cells.reduce((all,cell)=>all+Math.min(1.78,ratio(cell.hit)),0)/this.rows,tall=Math.max(Math.min(H/this.rows,1.12*W/full),130,Math.min(H/3.25,1.12*W/full)),whole=tall*this.rows;
    this.scrollTo=Math.max(0,Math.min(whole-H,this.scrollTo));this.scroll=ease(this.scroll,this.scrollTo,.14,dt);
    const big=Math.min(H*.5,tall*1.75),grow=this.rows>1?big*(this.rows-1)/Math.max(1,whole-big):1;
    this.grown=this.grown.map((now,row)=>ease(now,lit?.row===row?grow:1,.13,dt));
    const sum=this.grown.reduce((all,now)=>all+now,0);
    let y=whole<H?(H-whole)/2:-this.scroll;
    for(let row=0;row<this.rows;row++){
      const h=whole*this.grown[row]/sum,line=this.cells.filter(cell=>cell.row===row),total=line.reduce((all,cell)=>all+cut(cell.hit),0);
      for(const cell of line){
        const plain=cut(cell.hit),w=Math.min(W*.5,big*ratio(cell.hit)),others=total-plain,to=cell===lit&&others>0?Math.max(plain,w*others/(W-w)):plain;
        cell.wide=cell.wide?ease(cell.wide,to,.13,dt):to;
      }
      const all=line.reduce((now,cell)=>now+cell.wide,0);let x=this.left;
      for(const cell of line){cell.x=x;cell.y=y;cell.w=W*cell.wide/all;cell.h=h;x+=cell.w}
      y+=h;
    }
  }
  private light(lit:Cell|undefined,reach:number,H:number,dt:number,t:number){
    const loaded=this.cells.filter(cell=>cell.el?.querySelector('video')?.src);
    for(const cell of this.cells){
      const el=cell.el,video=el?.querySelector('video');if(!el||!video)continue;
      const dx=Math.max(cell.x-this.lamp.x,0,this.lamp.x-cell.x-cell.w),dy=Math.max(cell.y-this.lamp.y,0,this.lamp.y-cell.y-cell.h);
      cell.light=ease(cell.light,!cell.ready?0:cell===lit?1:Math.max(0,1-Math.hypot(dx,dy*1.2)/reach),.09,dt);
      Object.assign(el.style,{left:cell.x-14+'px',top:cell.y-12+'px',width:cell.w+28+'px',height:cell.h+24+'px'});
      el.toggleAttribute('data-lit',cell===lit);
      el.querySelector<HTMLElement>('i')!.style.opacity=String(cell.ready?.66-.66*Math.pow(cell.light,.7):1);
      const on=cell.light>.32&&cell.y<H&&cell.y+cell.h>0&&!this.picked;
      if(on)cell.lit=t;
      // A clip is fetched only when the light reaches it, one after another, and let go when many wait in the dark.
      if(on&&!video.src&&cell.hit.hasPreview&&t-this.asked>.14){this.asked=t;video.src=this.url(cell.hit,'preview')}
      if(!video.src)continue;
      if(on&&video.paused)void video.play().catch(()=>{});
      else if(!on&&!video.paused&&(this.picked||cell.light<.2))video.pause();
      video.toggleAttribute('data-on',video.readyState>2&&video.currentTime>0);
      if(loaded.length>MOST_VIDEOS&&!on&&loaded.every(other=>other.lit>=cell.lit)){video.removeAttribute('src');video.removeAttribute('data-on');video.load()}
    }
  }
  /** The chosen one grows from where it stood to the middle of the stage. */
  private enlarge(cell:Cell,W:number,H:number,dt:number){
    const el=this.el('.big'),part=this.el('.part');if(!el||!part)return;
    const hit=cell.hit,room=H-TOP-UNDER,h=Math.min(room,(W-200)/ratio(hit)),w=h*ratio(hit),to={x:this.left+(W-w)/2,y:TOP+(room-h)/2,w,h};
    for(const side of ['x','y','w','h'] as const)this.box[side]=ease(this.box[side],to[side],.13,dt);
    Object.assign(el.style,{left:this.box.x+'px',top:this.box.y+'px',width:this.box.w+'px',height:this.box.h+'px'});
    const wide=Math.max(w,Math.min(560,W-200));
    Object.assign(part.style,{left:this.left+(W-wide)/2+'px',top:to.y+h+12+'px',width:wide+'px'});
    const video=el.querySelector('video'),head=part.querySelector<HTMLElement>('.head')!;if(!video)return;
    if(!this.sliding&&video.duration&&(video.currentTime<this.start-.15||video.currentTime>this.start+this.used(hit)))video.currentTime=this.start;
    if(video.paused)void video.play().catch(()=>{});
    head.style.left=Math.min(100,video.currentTime/hit.duration*100)+'%';
  }
  private point=(e:PointerEvent)=>{
    const floor=e.currentTarget as HTMLElement,r=floor.getBoundingClientRect(),scale=r.width/floor.offsetWidth;
    this.hand={x:(e.clientX-r.left)/scale,y:(e.clientY-r.top)/scale,on:true,at:performance.now()};
  };

  view(){
    const p=this.p!;this.sync();
    const picked=this.picked,hit=picked?.hit,still=()=>{hit!.hasPreview=false;this.s.update()};
    return html`<section class="find" tabindex="-1" aria-label=${tr('pickRef')} aria-busy=${!!p.loading}>
      <div class="floor" ?inert=${!!picked} ?data-asking=${p.loading} @pointermove=${this.point} @pointerleave=${()=>{this.hand.on=false;this.hand.at=performance.now()}}
        @wheel=${{passive:true,handleEvent:(e:WheelEvent)=>{this.scrollTo+=e.deltaY*.9}}}>
        ${repeat(this.cells,cell=>cell.key,(cell,i)=>html`<button class="cell" data-hit=${cell.key} aria-label=${[cell.hit.title,cell.hit.duration+tr('sec')].join(' · ')}
          @focus=${(e:Event)=>{if((e.target as Element).matches(':focus-visible')){this.keyboard=true;this.focus=i;this.scrollTo=cell.y+this.scroll-(this.root.querySelector('.floor')!.clientHeight-cell.h)/2}}}
          @blur=${()=>{this.keyboard=false}} @click=${()=>this.pick(cell)}>
          <img alt="" draggable="false" src=${this.url(cell.hit,'thumb')} @load=${()=>{cell.ready=true}} @error=${()=>{cell.ready=true}}>
          <video muted .muted=${true} loop playsinline preload="none" @error=${(e:Event)=>{if((e.target as HTMLVideoElement).getAttribute('src'))cell.hit.hasPreview=false}}></video><i></i><time>${cell.hit.duration}${tr('sec')}</time></button>`)}
        <i class="pool"></i><i class="fades"></i></div>
      ${this.cells.length?nothing:this.nothingHere(p)}
      <div class="back" ?data-on=${!!hit} @click=${this.unpick}></div>
      ${hit?html`${keyed(picked!.key,html`<div class="big" data-stock-stage=${picked!.key}><img alt="" src=${this.url(hit,'thumb')}>${hit.hasPreview?html`<video muted .muted=${true} playsinline autoplay src=${this.url(hit,'preview')} @error=${still}></video>`:nothing}</div>`)}
        ${this.cells.length>1?html`<button class="step" data-by="-1" aria-label=${k('앞 영상','The one before')} ?disabled=${p.importing} @click=${()=>this.step(-1)}>‹</button>
        <button class="step" data-by="1" aria-label=${k('다음 영상','The next one')} ?disabled=${p.importing} @click=${()=>this.step(1)}>›</button>`:nothing}
        ${this.part(hit)}`:nothing}
    </section>`;
  }
  /** Under the clip: the piece that will be followed, slid along the whole. */
  private part(hit:Hit){
    const used=this.used(hit),site=this.p!.sites?.find(row=>row.id===hit.site)?.label||hit.site,swap=this.s.project.swapOn(),at=clock(this.start),length=used.toFixed(1).replace('.0','');
    const keys=(e:KeyboardEvent)=>{const by=({ArrowLeft:-.5,ArrowRight:.5} as Record<string,number>)[e.key];if(!by||this.p!.importing)return;e.preventDefault();this.move(this.start+by)};
    return html`<div class="part"><div class="track" role="slider" tabindex="0" aria-label=${tr('stretch')} aria-valuemin="0" aria-valuemax=${Math.max(0,hit.duration-used)} aria-valuenow=${this.start} aria-valuetext=${at} @pointerdown=${this.slide} @keydown=${keys}>
        <i class="used" style="left:${this.start/hit.duration*100}%;width:${used/hit.duration*100}%"></i><i class="head"></i></div>
      <div class="told"><span><b>${k(`${at}부터 ${length}초`,`${length} s from ${at}`)}</b>${swap?k('에 들어가요. 밀어서 옮겨요',' is used. Slide to move it'):k('를 따라 해요. 밀어서 옮겨요',' is followed. Slide to move it')}${hit.hasPreview?nothing:html` · ${tr('stNoPreview')}`}</span>
        <span>${[hit.author,site,hit.duration+tr('sec')].filter(Boolean).join(' · ')}</span></div></div>`;
  }
  private nothingHere(p:Stock){
    if(p.loading||!p.searched)return html`<div class="none"><span role="status">${k('동작을 찾는 중…','Looking for movements…')}</span></div>`;
    const site=p.sites?.some(row=>row.configured&&p.selected.includes(row.id)),shaped=!!(p.orientation||p.length||p.solo)&&p.results.length>0;
    return html`<div class="none"><h2>${!site?k('찾을 곳을 먼저 골라 주세요','Choose where to look first'):p.error?k('찾지 못했어요','The search did not work'):k('조건에 맞는 동작이 없어요','No movement fits')}</h2>
      ${p.error?html`<span role="alert">${p.error}</span>`:site?html`<span>${shaped?k('몇 명이든, 어떤 모양이든 보면 더 나와요','Any number of people and any shape shows more'):k('다른 말로 적어 보세요','Try other words')}</span>`:nothing}
      ${!site?html`<button @click=${()=>this.show('sites')}>${k('찾는 곳 보기','See the sites')}</button>`:p.error?html`<button @click=${()=>this.ask({})}>${k('다시 찾기','Look again')}</button>`:
        shaped?html`<button @click=${()=>this.sift({orientation:'',length:'',solo:false})}>${k('조건 풀기','Drop the conditions')}</button>`:nothing}</div>`;
  }

  /** The composer while looking: what is looked for is a sentence too. */
  say(){
    const p=this.p!,s=this.s,busy=!!p.importing,base=s.state.base,swap=s.project.swapOn(),picked=this.picked;
    const lead=swap?base?k('이 사람이 들어갈,','This person steps into a clip of'):k('사람을 바꿀,','Someone steps into a clip of'):
      base?k('이 사람이 따라 할,','This person follows a clip of'):k('따라 할,','Follow a clip of');
    const at=Math.max(0,STOCK_MOVES.findIndex(row=>row.id===p.move));
    const dial=(key:string,label:string,rows:Row[],now:string,turn:(id:string)=>void)=>{
      const i=Math.max(0,rows.findIndex(row=>row[0]===now));
      return html`<span class="phrase" ?data-free=${!now}>${wordDial({key,label,words:rows.map(row=>k(row[1],row[2])),now:i,open:false,disabled:busy,turn:to=>turn(rows[to][0]),press:()=>turn(rows[(i+1)%rows.length][0])})}</span>`;
    };
    const write=(e:KeyboardEvent)=>{if(e.key!=='Enter'||e.isComposing)return;const own=(e.currentTarget as HTMLInputElement).value.trim();if(own)this.ask({own})};
    return html`<div class="ask"><div class="say">${base?html`<span class="pic"><img src=${base.url} alt=""></span>`:nothing}<span>${lead}</span>
        ${dial('who',k('몇 명','How many'),WHO,p.solo?'solo':'any',id=>this.sift({solo:id==='solo'}))}
        ${this.writing?html`<input class="own" enterkeyhint="search" aria-label=${tr('search')} placeholder=${k('찾을 동작','a movement')} .value=${p.own} ?disabled=${busy} @keydown=${write}>`:
          html`<span class="phrase">${wordDial({key:'move',label:k('동작','Movement'),words:STOCK_MOVES.map(row=>k(MOVES[row.id][0],MOVES[row.id][1])),now:at,open:this.open==='moves',disabled:busy,
            turn:to=>this.ask({move:STOCK_MOVES[to].id},450),press:()=>this.show('moves')})}</span>`}${k(html`<span>영상</span>`,nothing)}</div>
        <button class="quiet" data-act="close-picker" @click=${this.leave}>${k('그만 찾기','Stop looking')}</button>
        <button class="run" data-act="use-hit" ?disabled=${!picked||busy} title=${picked?nothing:k('영상을 누르면 크게 볼 수 있어요','Press a clip to see it large')} @click=${this.use}>${busy?tr('importing'):
          picked&&this.start>=1?k(clock(this.start)+'부터 쓰기','Use from '+clock(this.start)):k('이 동작 쓰기','Use this movement')}</button></div>
      <div class="sentence">${dial('shape',k('모양','Shape'),SHAPE,p.orientation,orientation=>this.sift({orientation}))}<span class="phrase">·</span>${dial('long',tr('length'),LONG,p.length,length=>this.sift({length}))}
        <div class="tools"><button data-act="own-words" ?disabled=${busy} @click=${this.write}>${this.writing?k('골라서 찾기','Choose instead'):k('직접 적기','In my own words')}</button></div></div>
      ${p.error&&this.cells.length?html`<div class="notice" role="alert" data-error><span>${p.error}</span></div>`:nothing}${this.line(p)}`;
  }
  private write=()=>{
    this.writing=!this.writing;this.open='';
    if(!this.writing){if(this.p!.own)this.ask({own:''});else this.s.update();return}
    this.s.update();requestAnimationFrame(()=>this.root.querySelector<HTMLInputElement>('.own')?.focus());
  };
  private line(p:Stock){
    const names=(p.sites||[]).filter(site=>site.configured&&p.selected.includes(site.id)).map(site=>site.label).join(', '),n=this.cells.length,out=p.loading?0:this.s.project.stockLeftOut();
    const more=(p.sites||[]).some(site=>!site.configured&&!site.manual&&!site.business),few=n<7&&!p.loading&&p.searched&&!!names;
    return html`<div class="how"><nav class="chips"><button data-act="toggle-keys" aria-expanded=${this.open==='sites'} ?disabled=${!p.sites} @click=${()=>this.show('sites')}><strong>${!names?k('찾는 곳','Where to look'):
        p.loading?k(names+'에서 찾는 중…','Looking on '+names+'…'):k(`${names}에서 ${n}개`,`${n} on ${names}`)}</strong></button>
      ${out?html`<span>${k(`찾는 동작이 아닌 ${out}개는 뺐어요`,`${out} left out: another subject`)}</span>`:nothing}
      ${names&&more?html`<button @click=${()=>this.show('sites')}>${few?k('이 동작은 여기에 적어요. 찾는 곳 더하기','Few here. Add a site'):k('찾는 곳 더하기','Add a site')}</button>`:nothing}</nav></div>`;
  }
  tray(){
    const what=this.open||this.shown,p=this.p!;
    return html`<div class="fold" ?data-open=${!!this.open}><div><section class="tray" ?inert=${!this.open}><header><strong>${what==='moves'?k('어떤 동작을 찾을까요?','Which movement?'):k('찾는 곳','Where to look')}</strong><i></i>
        <button class="shut" aria-label=${tr('close')} @click=${()=>{this.open='';this.s.update()}}>×</button></header>
      ${what==='moves'?html`<div class="tips moves">${STOCK_MOVES.map((row,i)=>html`<article style="--n:${i/4}"><button data-move=${row.id} aria-pressed=${!p.own&&p.move===row.id}
          @click=${()=>{this.open='';this.writing=false;this.ask({move:row.id,own:''})}}><b>${k(MOVES[row.id][0],MOVES[row.id][1])}</b><span>${k(MOVES[row.id][2],MOVES[row.id][3])}</span></button></article>`)}</div>`:
        html`<div class="places">${p.sites?.map(site=>this.place(p,site))}</div>${p.error&&!this.cells.length?html`<p role="alert">${p.error}</p>`:nothing}<p>${tr('keysNote')}</p>`}</section></div></div>`;
  }
  private place(p:Stock,site:NonNullable<Stock['sites']>[number]){
    const busy=!!p.keyBusy,on=site.configured&&p.selected.includes(site.id),editing=this.site===site.id;
    const toggle=()=>{this.ask({selected:on?p.selected.filter(id=>id!==site.id):[...p.selected,site.id]})};
    const save=async(e:SubmitEvent)=>{
      e.preventDefault();const field=(e.currentTarget as HTMLFormElement).querySelector('input')!,value=field.value;field.value='';
      await this.s.project.saveKey(site.id,false,value);
      if(value.trim()&&this.p&&!this.p.error){this.site='';this.s.update()}
    };
    const edit=async()=>{this.site=editing?'':site.id;await this.s.update();this.root.querySelector<HTMLInputElement>('[data-key="'+CSS.escape(site.id)+'"]')?.focus()};
    const word=k(site.configured?'키 바꾸기':'키 넣기',site.configured?'Replace key':'Add key');
    return html`<div data-site=${site.id}><b>${site.label}</b>
      ${editing?html`<form @submit=${save}><input data-key=${site.id} aria-label=${site.label} type="password" autocomplete="off" spellcheck="false" placeholder=${site.configured?tr('keyReplace'):'API key'} ?disabled=${busy}>
          <button type="submit" data-act="save-key" ?disabled=${busy}>${tr(p.keyBusy===site.id?'keyChecking':'keySave')}</button></form>`:
        html`<span>${site.manual?tr('manualNote'):site.business?tr('business',{site:site.label}):site.configured?[on?k('여기서 찾아요','Searched'):k('지금은 빼 뒀어요','Left out for now'),site.license].join(' · '):k('무료 키를 받으면 같이 찾아요','Searched too once you add a free key')}</span>`}
      <nav>${site.manual?link(site.home,tr('openSite')):site.business?nothing:site.configured?html`
          <button aria-pressed=${on} @click=${toggle}>${on?k('빼 두기','Leave out'):k('같이 찾기','Search it')}</button>
          ${site.keySource==='environment'?html`<span>${tr('keyEnv')}</span>`:html`<button @click=${edit} ?disabled=${busy}>${editing?tr('close'):word}</button>${editing?html`<button data-act="remove-key" ?disabled=${busy} @click=${()=>{this.site='';void this.s.project.saveKey(site.id,true)}}>${k('키 지우기','Remove key')}</button>`:nothing}`}`:
        html`${link(site.keyUrl,tr('keyGet'))}<button @click=${edit} ?disabled=${busy}>${editing?tr('close'):word}</button>`}</nav></div>`;
  }
}
