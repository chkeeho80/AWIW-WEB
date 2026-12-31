import {LitElement,html,nothing,type PropertyValues} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {live} from 'lit/directives/live.js';
import {repeat} from 'lit/directives/repeat.js';
import {forgottenPicture,keepWriting,risenIn,rose,skyDays,skyPages,writing,type HomeJob,type HomeKind,type SkyEntry} from '../../data/home.ts';
import {original,thumbnail} from '../../data/library-media.ts';
import {getTrack,lyricTiming,soundWords} from '../../data/library-tracks.ts';
import {base} from '../../parts/base.ts';
import {pairStyle} from '../../parts/reminique/pair-style.ts';
import './adjust.ts';
import type {Adjusted} from './adjust.ts';
import type {HomeContext} from './context.ts';
import {busiestDays,figureOf} from './day-figure.ts';
import {Galaxy} from './galaxy.ts';
import {landingOf,type Landing} from './landing.ts';
import {KINDS,isSound,readLights,type Kind,type Lights} from './light.ts';
import {Making,type Status} from './making.ts';
import {Memory} from './memory.ts';
import './player.ts';
import type {Heard} from './player.ts';
import {textPoints} from './points.ts';
import {bodyOf,loudnessOf} from './sounds.ts';
import {Sky,type Item} from './sky.ts';
import {skyStyle} from './sky-style.ts';
import {dayLabel,fullDate,modelName,monthOf,tr} from './text.ts';
import {WholeGalaxy} from './whole-galaxy.ts';

type Entry=SkyEntry&{day:string};
/** Pages of results kept on each side of the eye. */
const AROUND=2;
const light=(kind?:Kind)=>`--light:var(--home-light-${kind??'image'})`;
/** The first sentence of what is said, and the next one too when that is only a greeting. */
const opening=(says:string)=>says.match(/^(?:[^.?!]{1,11}[.?!]+\s)?[^.?!]+[.?!]*/)?.[0].trim()??says;
const dated=<T extends SkyEntry>(entry:T):T&{day:string}=>({...entry,day:dayLabel(entry.at)});

/**
 * Home: one question in the middle of a quiet sky. A sentence becomes a small spiral galaxy while the result is made,
 * the galaxy falls into the result, and the result then joins the sky as its nearest star.
 */
export class HomeSky extends LitElement {
  static override properties={kind:{state:true},idea:{state:true},view:{state:true},viewing:{state:true},heard:{state:true},result:{state:true},leaving:{state:true}};
  context!:HomeContext;
  /** The welcome has just landed here: a few sentences to start from, until the first result. */
  welcomed=false;
  declare private kind:HomeKind|'auto';
  declare private idea:string;
  /** The result opened from the sky. It stays while its window fades out. */
  declare private view:Entry|undefined;
  declare private viewing:boolean;
  /** The sound opened from the sky, until it is back in its place. */
  declare private heard:Heard|undefined;
  /** The finished result, until it joins the sky. */
  declare private result:Landing|undefined;
  declare private leaving:boolean;
  private life=new AbortController();
  private lights!:Lights;
  private sky?:Sky;
  private making!:Making;
  private galaxy?:Galaxy;
  private pages=skyPages(this.life.signal);
  private loaded=new Set<number>();
  private reading=false;
  private readAgain=0;
  /** The last place of every day, for telling the time at a place without reading what is there. */
  private days:{day:string;until:number}[]=[];
  /** How many results there were when the days were read. */
  private counted=-1;
  private pairs?:ReturnType<HomeContext['mountAssistantPairs']>;
  private review?:HTMLDialogElement;
  private lastJob:HomeJob|null|undefined;
  private timers:number[]=[];
  private turn=0;
  private opened=0;
  private asked:Status|null=null;

  constructor(){
    super();
    const {idea,kind}=writing();
    this.kind=KINDS.find(one=>one===kind)??'auto';this.idea=idea;this.viewing=false;this.leaving=false;
  }
  /** Rare things in the sky; `events.show('comet')` starts one now while working on them. */
  get events(){return this.sky?.events}
  private find<T extends HTMLElement>(selector:string){return this.renderRoot.querySelector<T>(selector)!}

  protected override willUpdate(){
    this.making??=new Making({
      changed:()=>this.requestUpdate(),
      gather:(idea,kind)=>this.gather(idea,kind),
      recolour:kind=>this.galaxy?.recolour(kind),
      dissolve:()=>{this.galaxy?.dissolve();keepWriting(this.making.said,this.kind);},
      land:job=>void this.land(job),
      returned:idea=>{this.idea=idea;keepWriting(idea,this.kind);if(idea)this.focusField();},
    },this.context,this.life.signal);
  }
  protected override firstUpdated(){
    const {signal}=this.life;
    this.lights=readLights(this);
    this.sky=new Sky({canvas:this.find('.stars'),stage:this.find('.sky'),front:this.find('.front'),items:this.find('.items'),marks:this.find('.marks'),when:this.find('.when')},{
      lights:this.lights,signal:this.life.signal,
      resized:unit=>{this.style.setProperty('--unit',unit.toFixed(4));if(this.galaxy)this.sky!.layer(this.find('.galaxy'));},
      near:place=>void this.readAround(place),
      when:place=>monthOf(this.days.find(({until})=>place<until)?.day),
      remember:()=>{if(this.sky!.memory)return false;void this.remember();return true;},
      forgotten:()=>this.requestUpdate(),
      mayRise:()=>this.mayRise(),
    });
    this.sky.whole=new WholeGalaxy({canvas:this.find('.whole'),label:this.find('.star-day'),stage:this.find('.sky')},signal,day=>fullDate(day+'T00:00'));
    this.pairs=this.context.mountAssistantPairs({host:this.renderRoot,field:'.sentence',dock:this.find('.front'),
      context:()=>!this.making.busy&&!this.viewing&&(this.kind==='image'||this.kind==='auto')
        ?{surface:this.kind==='image'?'home-image':'home',id:this.kind,revision:this.turn}:null});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!this.review?.open){this.closeView();this.sky!.whole!.back();}},{signal});
    void this.readAround(0);
    if(this.welcomed)this.focusField();
    void this.making.resume().then(job=>{this.lastJob??=job?.review?job:null;});
  }
  override disconnectedCallback(){
    super.disconnectedCallback();
    this.life.abort();
    this.hold();
    this.pairs?.dispose();this.review?.close();this.galaxy?.stop();this.sky?.stop();
  }
  protected override updated(changed:PropertyValues){
    if(changed.has('idea')||changed.has('kind'))keepWriting(this.idea,this.kind);
    const {sky,making}=this;
    if(!sky)return;
    const items=this.find('.items').children;
    sky.items.forEach((item,i)=>{item.element=items[i] as HTMLElement});
    if(sky.memory)sky.memory.element=items[sky.items.length] as HTMLElement;
    sky.busy=making.busy;sky.up=!!making.said;sky.covered=this.viewing;
    if(this.asked!==making.status){
      this.asked=making.status;
      this.renderRoot.querySelector<HTMLElement>('.status [data-focus]')?.focus({preventScroll:true});
    }
  }
  /** Reads the nearest missing page around a place, one at a time, and lets go of what is far from it. */
  private async readAround(place:number){
    const {size}=this.pages,sky=this.sky!,middle=Math.floor(place/size),last=Math.max(0,Math.floor((sky.total-1)/size));
    // The one the eye stands in first, then every one from just behind it to as far as the stars are seen.
    const behind=Math.floor(Math.max(0,place-6)/size),ahead=Math.min(last,Math.floor((place+60)/size));
    const missing=[middle,...Array.from({length:ahead-behind+1},(_,i)=>behind+i)].find(page=>!this.loaded.has(page));
    if(missing===undefined||this.reading||performance.now()<this.readAgain)return;
    this.reading=true;
    try{
      const {entries,total}=await this.pages.read(missing);
      if(this.life.signal.aborted)return;
      sky.total=total;
      if(total!==this.counted)void this.readDays(total);
      this.loaded.add(missing);
      const wanted=(page:number)=>Math.abs(page-middle)<=AROUND;
      for(const page of this.loaded)if(!wanted(page))this.loaded.delete(page);
      sky.keep(at=>wanted(Math.floor(at/size)));
      sky.add(entries.map(dated));
      this.requestUpdate();
    }catch{this.readAgain=performance.now()+3000;}
    finally{this.reading=false;}
  }
  /** Every day and how much was made on it: tells the time at a place, and which days stand as constellations. */
  private async readDays(total:number){
    this.counted=total;
    const days=await skyDays(this.life.signal).catch(()=>undefined);
    if(!days){this.counted=-1;return;}
    let until=0;
    this.days=days.map(([day,count])=>({day,until:until+=count}));
    this.sky!.whole!.days=days;
    this.sky!.setFigures(busiestDays(days,new Date().toLocaleDateString('sv')).map(figureOf));
  }
  /** Once a year by itself, and never while a sentence is being written or a result is shown. */
  private mayRise(){
    const year=new Date().getFullYear();
    if(this.idea||this.result||this.making.said||this.making.status||this.shadowRoot!.activeElement||document.querySelector('dialog[open]')||risenIn()===year)return false;
    rose(year);
    return true;
  }
  private focusField(){void this.updateComplete.then(()=>this.find('.sentence').focus())}

  // ---- a forgotten result drifting by ----
  private async remember(){
    const {signal}=this.life,entry=await forgottenPicture(signal).catch(()=>undefined),sky=this.sky!;
    if(!entry||sky.items.some(item=>item.assetId===entry.assetId))return;
    await Object.assign(new Image(),{src:thumbnail(entry.assetId)}).decode().catch(()=>{});
    if(signal.aborted||sky.memory)return;
    sky.memory=new Memory(entry,sky.width,sky.height);
    this.requestUpdate();
  }
  private touchMemory(memory:Memory){
    if(memory.near){this.open({...memory.entry,day:fullDate(memory.entry.at)});return;}
    memory.come();
    this.requestUpdate();
  }

  // ---- making ----
  private submit(event:Event,adjust=false){
    event.preventDefault();
    const idea=this.idea.trim();
    if(this.making.busy)return;
    if(!idea){this.focusField();return;}
    const suggestPair=!!this.pairs?.canAdvise();
    this.turn++;
    this.pairs?.clear();
    this.sky!.home();
    keepWriting('',this.kind); // It is being made now; stopped or refused, it is kept again.
    void this.making.submit(idea,this.kind,{adjust,suggestPair});
  }
  private gather(idea:string,kind:HomeKind|'auto'){
    const sky=this.sky!,{width,height}=sky;
    let from=[[width/2,height*.13]];
    if(idea){
      const field=this.find('.sentence'),at=field.getBoundingClientRect(),stage=this.find('.sky').getBoundingClientRect(),zoom=stage.width/width,{fontSize,fontFamily}=getComputedStyle(field);
      from=textPoints(idea,(at.left-stage.left+at.width/2)/zoom,(at.top-stage.top+at.height/2)/zoom,`${fontSize} ${fontFamily}`,width,height);
    }
    this.galaxy?.stop();
    const galaxy=new Galaxy(sky.layer(this.find('.galaxy')),width,height,from,kind,this.lights,()=>{if(this.galaxy===galaxy)this.galaxy=undefined;});
    this.galaxy=galaxy;
  }
  private async land(job:HomeJob){
    this.lastJob=job;
    try{
      const landing=await landingOf(job,this.sky!,this.lights,this.life.signal);
      if(this.life.signal.aborted)return;
      const show=async()=>{
        if(landing.heard)landing.heard.late=performance.now()/1000-landing.at!;
        this.leaving=false;this.result=landing;
        this.welcomed=false;
        await this.updateComplete;
        const video=this.renderRoot.querySelector<HTMLVideoElement>('.result video');
        // The browser may refuse sound before the first touch.
        void video?.play().catch(()=>{video.muted=true;return video.play()}).catch(()=>{});
        this.joinLater(video??this.renderRoot.querySelector<HTMLElementTagNameMap['awiw-home-player']>('.result awiw-home-player')?.media);
      };
      if(this.galaxy)this.galaxy.condense(landing.points,()=>void show());
      else void show();
    }catch{
      if(this.life.signal.aborted)return;
      this.galaxy?.dissolve();
      this.join(job);
    }
  }
  private later(ms:number,act:()=>void){this.timers.push(window.setTimeout(act,ms))}
  private hold(){this.timers.forEach(clearTimeout);this.timers=[]}
  /** A result that plays stays until it has played; then it joins the sky. A still one is looked at for a while. */
  private joinLater(media?:HTMLMediaElement){
    const join=()=>this.join(this.result!.job);
    if(!media){this.later(9000,join);return;}
    media.addEventListener('ended',()=>this.later(4000,join),{once:true});
    const check=()=>{
      if(media.ended)return;
      if(media.paused)join();
      else this.later(4000,check);
    };
    this.later(12000,check);
  }
  /** The finished result shrinks into the sky and becomes its nearest star. */
  private join(job:HomeJob){
    this.hold();
    this.quiet('.result');
    const {assetId,lyrics}=job.result!,sky=this.sky!,{sound}=this.result??{};
    this.leaving=true;
    this.counted++;
    this.pages.joined({assetId,idea:job.idea||'',model:job.model||'',lyrics});
    if(!sky.items.some(item=>item.assetId===assetId))
      sky.join(dated({assetId,kind:job.kind,idea:job.idea||'',model:job.model||'',at:new Date().toISOString(),fromHome:true,name:'',lyrics,...sound}));
    this.later(1300,()=>{this.result=undefined;this.leaving=false;this.making.settle();});
  }
  private quiet(within:string){
    for(const media of this.renderRoot.querySelectorAll<HTMLMediaElement>(`${within} :is(video,awiw-home-player)`))media.pause();
  }

  // ---- looking at a result ----
  private open(entry:Entry,heard?:Heard){
    this.heard=heard;this.sky!.heard=heard&&entry as Item;
    this.view=entry;this.viewing=true;this.opened++;
  }
  /** A sound grows out of its place in the sky; its whole text or lyrics follow once they are read. */
  private async listen(item:Item){
    const {assetId,kind,says='',lyrics}=item,{signal}=this.life,asked=this.opened;
    const loudness=item.loudness??=await loudnessOf(item,signal),body=item.body??bodyOf(item,loudness,this.lights);
    if(signal.aborted||this.opened!==asked)return;
    this.open(item,{body,loudness,line:says,lyrics,from:item.seen});
    const add=(more:Partial<Heard>)=>{if(this.sky!.heard===item)this.heard={...this.heard!,...more};};
    if(kind==='voice')void getTrack(assetId,signal).then(track=>add({line:soundWords(track)||says})).catch(()=>{});
    if(kind==='music'&&!lyrics)void lyricTiming(assetId,false,signal).then(({status,lines})=>{if(status==='timed'&&lines?.length)add({lyrics:{timed:true,lines}});}).catch(()=>{});
  }
  private settled(){this.heard=undefined;this.view=undefined;this.sky!.heard=undefined}
  private closeView(){this.viewing=false;this.quiet('.view');this.quiet('.hearing')}
  private showReview(landed:boolean){
    const job=this.lastJob!;
    const dialog=this.context.review(job,()=>{if(landed&&this.result?.job===job&&!this.leaving)this.joinLater();});
    if(!dialog)return;
    this.review=dialog;
    this.quiet('.sky');
    if(landed)this.hold();
  }
  private again(idea:string){
    this.closeView();
    this.sky!.home();
    if(this.result&&!this.leaving)this.join(this.result.job);
    this.later(1400,()=>{this.idea=idea;this.focusField();});
  }

  private media(kind:Kind,shown:{src:string;height?:number;poster?:string}){
    const height=shown.height?`height:${shown.height}px`:'';
    return kind==='video'?html`<video src=${shown.src} poster=${shown.poster??nothing} style=${height} controls autoplay playsinline></video>`
      :html`<img src=${shown.src} alt="" style=${height}>`;
  }
  private links(idea:string,assetId:string,kind:Kind){
    return html`<div class="links" slot="links">${idea?html`<button type="button" class="main" @click=${()=>this.again(idea)}>${tr('again')}</button>`:nothing}
      <button type="button" @click=${()=>{this.closeView();this.context.openMedia(assetId,{mediaType:isSound(kind)?'audio':kind});}}>${tr('openAsset')}</button></div>`;
  }
  private reviewButton(job:HomeJob|null|undefined,landed:boolean){
    return job?.review?html`<button type="button" class="review" @click=${()=>this.showReview(landed)}>✧ ${this.context.reviewLabel(job.review)}</button>`:nothing;
  }
  private renderResult(landing:Landing){
    const {job,heard}=landing,{assetId}=job.result!;
    const measured=job.review?.checks?.find(({topic})=>['musicLength','musicLimit','duration','sfxLength'].includes(topic))?.actual;
    const length=job.kind==='sfx'?Number((measured??job.seconds??0).toFixed(3)):measured?Number(measured.toFixed(2)):Math.round(job.seconds||0);
    const facts=[job.model&&modelName(job.model),job.kind==='image'?tr('shape_'+(job.shape||'square')):length&&job.kind!=='voice'?tr('seconds',{n:length}):''].filter(Boolean);
    const about=html`<div class="meta" slot="about"><b>${tr(job.kind)}</b>${facts.map(fact=>html` · ${fact}`)}${this.reviewButton(job,true)}</div>
      ${this.links(job.idea||'',assetId,job.kind)}`;
    return heard?html`<awiw-home-player under .asset=${assetId} .kind=${job.kind} .heard=${heard} .stage=${this.sky}>${about}</awiw-home-player>`
      :html`${this.media(job.kind,landing)}${about}`;
  }
  private renderView({assetId,kind,day,model,idea}:Entry){
    const shown=kind==='video'?{src:original(assetId),poster:thumbnail(assetId)}:{src:thumbnail(assetId)};
    const {heard}=this,length=Math.round(heard?.loudness.seconds??0);
    const about=html`<div class="meta" slot="about"><b>${tr(kind)}</b>${heard?` · ${Math.floor(length/60)}:${String(length%60).padStart(2,'0')}`:nothing} · ${day}${model?` · ${modelName(model)}`:nothing}${idea?html`<p>${idea}</p>`:nothing}${
        this.lastJob?.result?.assetId===assetId?this.reviewButton(this.lastJob,false):nothing}</div>
      ${this.links(idea,assetId,kind)}`;
    return heard?html`<awiw-home-player class="hearing" style=${light(kind)} .open=${this.viewing} .asset=${assetId} .kind=${kind} .heard=${heard} .stage=${this.sky}
      @away=${this.closeView} @settled=${this.settled}>${about}</awiw-home-player>`:html`${this.media(kind,shown)}${about}`;
  }
  private renderStatus(){
    const {status,draft}=this.making;
    if(draft)return html`<awiw-home-adjust .idea=${this.making.said} .plan=${draft} .picker=${this.context.variationPicker}
      @adjusted=${({detail}:CustomEvent<Adjusted|null>)=>this.making.finishAdjusting(detail)}></awiw-home-adjust>`;
    if(!status)return nothing;
    return html`<div class="status ${status.wide??''}">${status.text?html`<span>${status.text}</span>`:nothing}${status.models?html`<div class="models" role="group">${status.models.map(({id,name,about,size,licence})=>
      html`<button type="button" aria-pressed=${id===status.chosen} @click=${()=>this.making.press(id)}><b>${name}</b><span>${about}</span><span>${size}</span><small>${licence}</small></button>`)}</div>`:nothing}${status.options?.map(({id,label,main,focus})=>
      html`<button type="button" class=${main?'main':''} ?data-focus=${focus} @click=${()=>this.making.press(id)}>${label}</button>`)}</div>`;
  }
  /** A sound is told by what it says; a picture speaks for itself. */
  private caption({kind,day,says,idea,fromHome}:Entry){
    if(!isSound(kind))return html`<b>${tr(kind)}</b> · ${day}${fromHome?nothing:` · ${tr('fromAssets')}`}`;
    const said=kind==='voice'&&says?`“${opening(says)}”`:says||idea;
    return html`<b>${said||tr(kind)}</b> · ${day}`;
  }
  protected override render(){
    const {sky,making,result,view}=this,memory=sky?.memory;
    return html`<div class="sky ${making.draft?'adjusting':''}" @wheel=${this.wheel}>
      <canvas class="stars"></canvas>
      <canvas class="whole" hidden></canvas>
      <div class="items">${repeat(sky?.items??[],item=>item.assetId,item=>html`<button type="button" class="item ${item.kind} ${item.joined?'joined':''}"
          aria-label=${item.says||item.idea||item.name||item.day} @click=${()=>isSound(item.kind)?void this.listen(item):this.open(item)}>
          ${isSound(item.kind)?html`<span class="sound"></span>`:html`<img src=${thumbnail(item.assetId)} alt="" loading="lazy" decoding="async">`}
          <span class="caption">${this.caption(item)}</span></button>`)}${
        memory?html`<button type="button" class="item memory ${memory.near?'':'star'}" aria-label=${tr('memory')} @click=${()=>this.touchMemory(memory)}>
          <img src=${thumbnail(memory.entry.assetId)} alt=""><span class="caption"><b>${tr('memory')}</b> · ${fullDate(memory.entry.at)}</span></button>`:nothing}</div>
      <div class="marks">${sky?.days.map(({day})=>html`<div>${day}</div>`)}</div>
      <div class="when" aria-hidden="true"></div>
      <div class="star-day" aria-hidden="true"></div>
      <canvas class="galaxy"></canvas>
      <form class="front ${making.said?'up':''} ${this.welcomed?'welcomed':''}" autocomplete="off" @submit=${this.submit}>
        <h1>${tr('ask')}</h1>
        <input class="sentence" maxlength="600" placeholder=${tr('field')} aria-label=${tr('ask')} ?hidden=${!!making.said}
          .value=${live(this.idea)} @input=${({target}:{target:HTMLInputElement})=>{this.idea=target.value;this.sky!.whole!.back();}}>
        <div class="said" ?hidden=${!making.said}>${making.said}</div>
        ${this.welcomed&&!making.said?html`<div class="ideas">${['idea1','idea2','idea3'].map(key=>html`<button type="button" @click=${()=>{this.idea=tr(key);this.focusField();}}>${tr(key)}</button>`)}</div>`:nothing}
        <div class="kinds">${(['auto',...KINDS] as const).map((kind,i)=>html`${i?html`<i>·</i>`:nothing}<button type="button" class=${kind===this.kind?'on':''}
          @click=${()=>{this.kind=kind;this.focusField();void this.updateComplete.then(()=>this.pairs?.sync());}}>${tr(kind)}</button>`)}</div>
        <button type="button" class="adjust" @click=${(event:Event)=>this.submit(event,true)}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
          stroke-width="1.5" aria-hidden="true"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>${tr('adjust')}</button>
      </form>
      ${this.renderStatus()}
      <div class="result ${result?.heard?'heard':''} ${result?this.leaving?'away':'in':''}" style="${light(result?.job.kind)};top:${result?.top??0}px">${result?this.renderResult(result):nothing}</div>
      ${this.heard&&view?keyed(this.opened,this.renderView(view)):nothing}
      <div class="view ${this.viewing&&!this.heard?'in':''}" @click=${(event:Event)=>{if(event.target===event.currentTarget)this.closeView();}}>
        <div class="card" style=${light(view?.kind)}>${view&&!this.heard?keyed(this.opened,this.renderView(view)):nothing}</div></div>
    </div>`;
  }
  private wheel(event:WheelEvent){
    if(this.making.busy||this.viewing)return;
    event.preventDefault();
    this.sky!.travel(event.deltaY);
  }
  static override styles=[base,pairStyle,skyStyle];
}
customElements.define('awiw-home-sky',HomeSky);
declare global{interface HTMLElementTagNameMap{'awiw-home-sky':HomeSky}}
