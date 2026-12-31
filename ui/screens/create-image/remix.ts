// One picture in the middle and the six that grew from it around it. Pointing at one, the middle melts into its world;
// pressed, it takes the middle and six more grow from it. The way there stands at the top, to go back.
import {LitElement,css,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as k} from '../../../shared/i18n.js';
import {stepName} from '../../../shared/spoken-edit.js';
import {base,motionReduced} from '../../parts/base.ts';
import {starFriend} from '../../parts/star/friend.ts';
import '../../parts/large-picture.ts';
import type {LargePicture} from '../../parts/large-picture.ts';
import {localAiLabel,openLocalAi} from '../../parts/local-ai/window.ts';
import {imageActive,type ImageSession} from '../../data/create-image.ts';
import {pictureOf,type Shown} from '../../data/image-fix.ts';
import {grownFrom,makeLarge,tooLarge,Spread,WAYS} from '../../data/image-remix.ts';
import {stopEnlarge} from '../../data/image-enlarge.ts';

type Box={x:number;y:number;w:number;h:number;near?:number};
/** One picture on the page. It keeps its element while its part changes: around, in the middle, on its way out. */
type Pic={key:number;id:string;url:string;name:string;seed:string;part:'core'|'side'|'gone';spot:number;box:Box;fresh:boolean;hid:boolean;ready:boolean;wait:number;born:number;until:number};
type Melt={key:number;url:string;x:string;y:string;on:boolean;until:number};
export type RemixHost={session:()=>ImageSession;spread:Spread;usable:()=>boolean;save:()=>void;report:(e:unknown)=>void;toast:(text:string)=>void;
  fold:()=>void;
  /** The same picture with the field for what to change. */
  words:()=>void;video:(shown:Shown)=>void;hub:(environmentId:string)=>void};

/** Where everything stands on a page of this size, between the side menu and the star at the right, the way back above and
 *  the words below: the middle takes what fits, the six stand round it in two uneven arcs. */
function layout(W:number,H:number,aspect:number){
  const top=H*.1,free=H-82-top,cx=W/2+10,cy=top+free/2,room=W-160,wide=aspect>1.05;
  let h=free*.92,w=h*aspect;const most=room*(wide?.44:.36);if(w>most){w=most;h=w/aspect}
  const side=(room-w)/2,tall=Math.min(free*.42,side*(wide?.68:.38)/aspect),[close,far]=(wide?[.46,.6]:[.29,.735]).map(part=>w/2+side*part),apart=wide?.33:.27;
  const around=([[-1,close,-1,.94],[-1,far,-.12,1.1],[-1,close,.98,.86],[1,close,-.98,.86],[1,far,.08,1.12],[1,close,1,.95]] as const).map(([way,away,down,near]):Box=>{
    const height=tall*near,width=height*aspect;
    return {x:cx+way*Math.min(away,room/2-width/2),y:cy+down*apart*free,w:width,h:height,near};
  });
  return {core:{x:cx,y:cy,w,h} as Box,around,top:{x:cx,y:H*.055,w:H*.074*aspect,h:H*.074} as Box,name:Math.max(14,Math.min(26,H*.0155))};
}

export class ImageRemix extends LitElement{
  static properties={host:{attribute:false}};
  declare host:RemixHost;
  private pics:Pic[]=[];
  private melts:Melt[]=[];
  private airs:{key:number;url:string;until:number}[]=[];
  private idea='';
  private near=false;
  private keys=0;
  private turnShown='';
  /** An earlier six that is looked at again: of which picture, and which time. */
  private back={of:'',turn:0};
  private large?:{id:string;job?:string};
  private made=new Set<string>();
  private aspects=new Map<string,number>();
  private box={w:0,h:0};
  private place=layout(1,1,1);
  private watcher?:ResizeObserver;
  private frame=0;
  private sweeper?:number;
  private hand={x:0,y:0};
  private air={x:0,y:0};

  connectedCallback(){
    super.connectedCallback();starFriend.crowded=true;
    this.watcher=new ResizeObserver(()=>this.requestUpdate());this.watcher.observe(this);
    this.addEventListener('pointermove',this.move);
    this.frame=requestAnimationFrame(this.drift);
  }
  disconnectedCallback(){
    super.disconnectedCallback();starFriend.crowded=false;this.watcher?.disconnect();this.removeEventListener('pointermove',this.move);
    cancelAnimationFrame(this.frame);clearTimeout(this.sweeper);
  }
  private get s(){return this.host.session()}
  private get core(){return this.pics.find(pic=>pic.part==='core')}
  private get sides(){return this.pics.filter(pic=>pic.part==='side')}
  private get at(){return this.s.work.selectedId}
  /** The six are being thought of or painted. */
  private get growing(){return this.host.spread.busy||this.painting.length>0}
  private get painting(){const {s}=this;return grownFrom(s.work.branch,this.at).rows.map(([id])=>id).filter(id=>s.jobs.some(job=>job.promptId===id&&imageActive(job)))}
  private get free(){const {s}=this;return this.host.usable()&&!s.submissionBlocked}

  // ---------- what is on the page ----------
  private add(pic:Partial<Pic>&Pick<Pic,'id'|'part'|'box'>){
    const row:Pic={key:++this.keys,url:'',name:'',seed:'',spot:0,fresh:true,hid:true,ready:false,wait:0,born:performance.now(),until:0,...pic};
    this.pics.push(row);return row;
  }
  private leave(pic:Pic,box:Box){pic.part='gone';pic.hid=true;pic.wait=0;pic.box=box;pic.until=performance.now()+1200}
  /** Out of the way, the way it stood from the middle. */
  private apart(box:Box){const {core}=this.place;return {...box,x:box.x+(box.x-core.x)*.35,y:box.y+(box.y-core.y)*.35,w:box.w*.9,h:box.h*.9}}
  private get start(){const {core}=this.place;return {...core,w:core.w*.8,h:core.h*.8}}
  protected willUpdate(){
    const {clientWidth:w,clientHeight:h,s}=this,now=performance.now();
    this.settle();
    const at=pictureOf(s,this.at);
    if(!w||!h||!at)return;
    this.box={w,h};
    const known=this.aspects.get(at.url)||(at.source?at.source.width/at.source.height:0),before=this.core;
    this.place=layout(w,h,known||(before?this.place.core.w/this.place.core.h:832/1216));
    if(before?.id!==at.job){
      const came=this.sides.find(pic=>pic.id===at.job&&pic.ready);
      for(const pic of this.sides)if(pic!==came)this.leave(pic,this.apart(pic.box));
      if(before)this.leave(before,this.place.top);
      if(came){came.part='core';came.seed='';came.wait=0}
      else this.add({id:at.job,part:'core',url:at.url,box:before?this.place.top:this.place.core,ready:!before});
      this.melts=[];this.turnShown='';
    }
    const core=this.core!;core.url=at.url;
    if(this.airs.at(-1)?.url!==at.url){for(const air of this.airs)air.until||=now+1800;this.airs.push({key:++this.keys,url:at.url,until:0})}
    this.grow(at,now);
    for(const pic of this.pics)if(!pic.fresh){
      if(pic.part==='core'){pic.box=this.place.core;pic.hid=!known}
      if(pic.part==='side'){pic.box=this.place.around[pic.spot];pic.hid=false}
      if(now-pic.born>2600)pic.wait=0;
    }
    this.pics=this.pics.filter(pic=>pic.part!=='gone'||pic.until>now);
    this.melts=this.melts.filter(melt=>!melt.until||melt.until>now);
    this.airs=this.airs.filter(air=>!air.until||air.until>now);
  }
  private grow(at:Shown,now:number){
    const {s}=this,{spread}=this.host,busy=spread.busy&&spread.from===at.job,grown=grownFrom(s.work.branch,at.job,this.back.of===at.job?this.back.turn:0),turn=busy?spread.turn:grown.turn;
    const rows=turn===grown.turn?grown.rows:[],shown=at.job+' '+turn;
    if(this.turnShown!==shown){
      for(const pic of this.sides)this.leave(pic,this.start);
      this.turnShown=shown;this.melts=[];
    }
    for(let spot=0;spot<WAYS;spot++){
      const row=rows.find(([,way])=>way.spot===spot),pic=this.sides.find(one=>one.spot===spot);
      if(!row&&!busy){if(pic)this.leave(pic,this.start);continue}
      const side=pic||this.add({id:'',part:'side',spot,seed:at.url,box:this.start,wait:spot*130+(this.pics.some(one=>one.part==='gone')?600:200),born:now});
      if(row){side.id=row[0];side.name=row[1].name;side.url||=pictureOf(s,row[0])?.url||''}
    }
  }
  /** Those that were stopped or came to nothing leave; the others stay. */
  private settle(){
    const {s}=this;if(s.canceling)return;
    let why:unknown='';
    for(const id of Object.keys(s.work.branch.ways)){
      const job=s.jobs.find(row=>row.promptId===id);
      if(!job||imageActive(job)||job.status==='complete')continue;
      if(['failed','error'].includes(job.status))why=job.error||k('그리지 못한 그림이 있어요','Some pictures could not be made');
      s.drop(id);this.host.save();
    }
    if(why)s.error=typeof why==='string'?why:k('그리지 못한 그림이 있어요','Some pictures could not be made');
  }
  protected updated(){
    const fresh=[...this.pics,...this.melts.map(melt=>({get fresh(){return !melt.on&&!melt.until},set fresh(_){melt.on=true}}))].filter(row=>row.fresh);
    if(fresh.length){void this.offsetWidth;this.renderRoot.querySelectorAll<HTMLElement>('.pic,.melt').forEach(el=>el.offsetWidth);for(const row of fresh)row.fresh=false;this.requestUpdate()}
    clearTimeout(this.sweeper);
    if([...this.pics,...this.melts,...this.airs].some(row=>row.until))this.sweeper=window.setTimeout(()=>this.requestUpdate(),700);
  }

  // ---------- the hand ----------
  private move=(e:PointerEvent)=>{
    const {left,top,width,height}=this.getBoundingClientRect(),x=(e.clientX-left)/width,y=(e.clientY-top)/height,{core}=this.place;
    this.hand={x:x-.5,y:y-.5};
    const near=Math.abs(x*this.box.w-core.x)<core.w/2&&Math.abs(y*this.box.h-core.y)<core.h/2;
    if(near!==this.near){this.near=near;this.requestUpdate()}
  };
  /** Everything hangs in the air: what is nearer answers the hand a little more. */
  private drift=(time:number)=>{
    this.frame=requestAnimationFrame(this.drift);
    if(document.hidden||motionReduced()){return}
    const {air,hand}=this;air.x+=(hand.x-air.x)*.035;air.y+=(hand.y-air.y)*.035;
    for(const el of this.renderRoot.querySelectorAll<HTMLElement>('.pic')){
      const core=el.dataset.part==='core',depth=core?5:Number(el.dataset.near)*20,n=Number(el.dataset.spot)+1;
      el.style.translate=`${(-air.x*depth*1.6).toFixed(2)}px ${(-air.y*depth+(core?0:Math.sin(time/2600+n*1.7)*4)).toFixed(2)}px`;
    }
  };
  private over(pic?:Pic){
    const now=performance.now(),{core}=this.place;
    for(const melt of this.melts)if(!melt.until){melt.on=false;melt.until=now+650}
    if(pic?.ready&&pic.part==='side')this.melts.push({key:++this.keys,url:pic.url,x:pic.box.x<core.x?'-8%':'108%',y:50+(pic.box.y-core.y)/this.box.h*150+'%',on:false,until:0});
    this.requestUpdate();
  }
  private async spread(){
    const {spread}=this.host;
    if(!this.free)return;
    this.back={of:'',turn:0};await spread.start(this.at,this.idea.trim());
  }
  private async go(id:string,grow:boolean){
    const {s}=this,{spread}=this.host;
    if(!this.free||id===this.at)return;
    if(spread.busy)spread.stop();
    // Back where it came from, among the six it was one of.
    const way=s.work.branch.ways[this.at];this.back={of:id,turn:way?.from===id?way.turn:0};
    s.work.selectedId=id;s.work.file=0;s.error='';spread.needs='';this.host.save();
    if(grow&&!grownFrom(s.work.branch,id).rows.length)await this.spread();
  }
  private async press(){
    const {spread}=this.host,{painting,s}=this;
    if(!spread.busy&&!painting.length)return this.spread();
    spread.stop();this.requestUpdate();
    if(painting.length&&!s.dispatching)await s.stop(painting);
  }
  private look(shown:Shown){
    const img=this.renderRoot.querySelector<HTMLImageElement>('.pic[data-part=core] .own')!;
    void this.renderRoot.querySelector<LargePicture>('awiw-large-picture')!.show({src:shown.url,name:shown.name,width:img.naturalWidth,height:img.naturalHeight,from:img.getBoundingClientRect()});
  }
  private async enlarge(shown:Shown){
    const {signal,fetcher}=this.s,{large}=this,key=shown.url;
    if(large){if(large.job)await stopEnlarge(large.job);return}
    const mine:{id:string;job?:string}=this.large={id:key};this.requestUpdate();
    try{
      const row=await makeLarge(fetcher,signal,{url:shown.url,name:shown.name,assetId:shown.source?.assetId},id=>{mine.job=id;this.requestUpdate()});
      if(row){this.made.add(key);this.host.toast(k('4K 그림을 자산에 만들었어요 · ','4K picture made in Assets · ')+row.width+' × '+row.height)}
    }catch(e){if(!signal.aborted){if(tooLarge(e))this.made.add(key);this.host.toast(tooLarge(e)?k('이미 4K만큼 큰 그림이에요','This picture is 4K already'):(e as Error).message)}}
    finally{this.large=undefined;this.requestUpdate()}
  }

  // ---------- views ----------
  /** The pictures on the way to the one in the middle, the first of them included. */
  private trail(){
    const {s}=this,{branch,fix}=s.work,rows:{id:string;name:string;shown:Shown}[]=[];
    for(let at:string|undefined=this.at,n=0;at!==undefined&&n<200;n++){
      const from:string|undefined=branch.ways[at]?.from??fix.steps[at]?.from;
      if(from===undefined)break;
      const shown=pictureOf(s,from),name=branch.ways[from]?.name||(fix.steps[from]?stepName(fix.steps[from].words):k('처음 그림','First picture'));
      if(shown)rows.unshift({id:from,name,shown});
      at=from;
    }
    return rows.length>9?[rows[0],...rows.slice(-8)]:rows;
  }
  private picture(pic:Pic){
    const {place,melts}=this,{core}=place,{box}=pic,scale=box.w/core.w,isCore=pic.part==='core',side=pic.part==='side',open=side&&pic.ready;
    return html`<button type="button" class="pic" data-part=${pic.part} data-near=${box.near||1} data-spot=${pic.spot} ?data-hid=${pic.hid} ?data-ready=${pic.ready} ?data-still=${pic.fresh}
      tabindex=${isCore||open?0:-1} aria-hidden=${pic.part==='gone'?'true':nothing} aria-label=${isCore?k('크게 보기','See it large'):pic.name||nothing} ?disabled=${side&&!pic.ready}
      style=${styleMap({width:core.w+'px',height:core.h+'px',transform:`translate(${box.x-core.w/2}px,${box.y-core.h/2}px) scale(${scale})`,'--name':place.name/scale+'px','--wait':pic.wait+'ms',
        '--mx':box.x<core.x?'100%':'0%','--my':50-(box.y-core.y)/this.box.h*110+'%'})}
      @pointerenter=${()=>side&&this.over(pic)} @pointerleave=${()=>side&&this.over()} @focus=${()=>open&&this.over(pic)} @blur=${()=>side&&this.over()}
      @click=${()=>{if(isCore){const shown=pictureOf(this.s,this.at);if(shown)this.look(shown)}else if(open)void this.go(pic.id,true).catch(this.host.report)}}>
      <span class="face">${pic.seed?html`<img class="seed" src=${pic.seed} alt="">`:nothing}
        ${pic.url?html`<img class="own" src=${pic.url} alt="" @transitionend=${(e:TransitionEvent)=>{if(e.propertyName==='--reveal'){pic.seed='';this.requestUpdate()}}} @load=${(e:Event)=>{const img=e.currentTarget as HTMLImageElement;this.aspects.set(pic.url,img.naturalWidth/img.naturalHeight);pic.ready=true;this.requestUpdate()}}>`:nothing}
        ${isCore?repeat(melts,melt=>melt.key,melt=>html`<img class="melt" ?data-on=${melt.on} src=${melt.url} alt="" style=${styleMap({'--mx':melt.x,'--my':melt.y})}>`):nothing}</span>
      ${side?html`<span class="name">${pic.name}</span>`:nothing}</button>`;
  }
  /** Every six that grew from this picture, one time after another. */
  private times(){
    const {turn,turns}=grownFrom(this.s.work.branch,this.at,this.back.of===this.at?this.back.turn:0),n=turns.indexOf(turn);
    if(turns.length<2||this.growing)return nothing;
    const step=(to:number,sign:string,label:string)=>html`<button type="button" aria-label=${label} title=${label} ?disabled=${turns[to]===undefined} @click=${()=>{this.back={of:this.at,turn:turns[to]};this.requestUpdate()}}>${sign}</button>`;
    return html`<div class="times">${step(n-1,'‹',k('앞서 나온 변주','The variations before'))}<span role="status">${n+1} / ${turns.length}</span>${step(n+1,'›',k('다음에 나온 변주','The variations after'))}</div>`;
  }
  private tools(shown:Shown){
    const {core}=this.place,{large}=this,mine=large?.id===shown.url,{video}=this.host,made=this.made.has(shown.url);
    const still=!this.growing&&!this.sides.length;
    return html`<nav class="tools" ?data-on=${this.near||still||mine} style=${styleMap({left:core.x+'px',top:core.y+core.h/2-14+'px'})} aria-label=${k('이 그림으로','With this picture')}>
      <button type="button" @click=${()=>this.look(shown)}>${k('크게 보기','See large')}</button>
      <button type="button" @click=${()=>this.host.words()}>${k('말로 고치기','Change by words')}</button>
      <button type="button" @click=${()=>video(shown)}>${k('영상으로','To video')}</button>
      ${made?nothing:html`<button type="button" ?disabled=${!!large&&!mine} @click=${()=>void this.enlarge(shown)}>${mine?k('4K 멈추기','Stop 4K'):k('4K로','Make it 4K')}</button>`}
      <a href=${shown.url} download=${shown.name||'picture.png'}>${k('내려받기','Download')}</a></nav>`;
  }
  private get status(){
    const {spread}=this.host,done=this.sides.filter(pic=>pic.ready).length;
    if(spread.stage==='reading')return k('그림을 읽고 있어요','Reading the picture');
    if(spread.stage==='thinking')return k('갈 곳을 떠올리고 있어요','Thinking of where it could go')+(spread.by?' · '+spread.by:'');
    if(this.growing)return k(`${WAYS}장 중 ${done}장`,`${done} of ${WAYS}`);
    return '';
  }
  private notice(){
    const {spread}=this.host,{s}=this;
    if(s.work.imageUncertain)return nothing;
    const [text,label,run]=spread.needs==='reader'?[k('이 PC에서 그림을 읽을 작은 AI가 필요해요','A small AI that reads pictures on this PC is needed'),localAiLabel(),async()=>{await openLocalAi(s.signal);spread.needs='';this.requestUpdate()}] as const:
      spread.needs==='engine'?[k('이 그림에서 새로 그릴 모델이 필요해요 · FLUX.3 또는 Qwen Image','A model that paints from a picture is needed · FLUX.3 or Qwen Image'),k('모델 준비하기','Get a model'),async()=>this.host.hub(s.work.environmentId)] as const:
      s.error?[s.error,'',null] as const:[];
    return text?html`<p class="notice" role="alert">${text}${run?html`<button type="button" @click=${()=>run().catch(this.host.report)}>${label}</button>`:nothing}</p>`:nothing;
  }
  render(){
    if(!this.core)return nothing;
    const shown=pictureOf(this.s,this.at),{status,growing}=this;
    return html`${repeat(this.airs,air=>air.key,air=>html`<i class="air" ?data-out=${!!air.until} style=${styleMap({backgroundImage:`url("${air.url}")`})}></i>`)}
      ${repeat(this.pics,pic=>pic.key,pic=>this.picture(pic))}
      <nav class="trail" style=${styleMap({'--aspect':String(this.place.core.w/this.place.core.h),left:this.place.core.x+'px'})} aria-label=${k('지나온 그림','The way here')}>
        ${repeat(this.trail(),row=>row.id,row=>html`<button type="button" title=${row.name} aria-label=${row.name} style=${styleMap({backgroundImage:`url("${row.shown.url}")`})} @click=${()=>void this.go(row.id,false)}></button>`)}</nav>
      ${shown?this.tools(shown):nothing}
      <div class="foot" style=${styleMap({left:this.place.core.x+'px'})}><slot></slot>${this.notice()}
        <div class="say"><input .value=${live(this.idea)} maxlength="1000" aria-label=${k('원하는 쪽','Which way')} placeholder=${status||k('원하는 쪽이 있으면 한마디','A word on which way, if you like')}
            @input=${(e:Event)=>{this.idea=(e.target as HTMLInputElement).value;this.requestUpdate()}}
            @keydown=${(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing&&!growing){e.preventDefault();void this.spread()}}}>
          <span role="status">${this.idea?status:''}</span></div>
        <button type="button" class="go" ?data-stop=${growing} ?disabled=${growing?this.s.canceling:!this.free} @click=${()=>void this.press().catch(this.host.report)}>${growing?k('멈추기','Stop'):this.sides.length?k('다시 변주','Vary again'):k('변주하기','Vary')}</button>
        <button type="button" class="fold" @click=${()=>this.host.fold()}>${k('접기','Fold')}</button>${this.times()}</div>
      <awiw-large-picture @keydown=${(e:KeyboardEvent)=>{if(e.key==='Escape')e.stopPropagation()}}></awiw-large-picture>`;
  }
  static styles=[base,css`
    :host {position:absolute;inset:0;overflow:hidden;background:var(--color-stage);color:var(--create-paper);user-select:none}
    button,input,a {font:inherit;color:inherit;border:0;background:none;padding:0;text-decoration:none}
    button:enabled,a {cursor:pointer}
    .air {position:absolute;inset:-12%;background:center/cover;filter:var(--filter-remix-air);transition:opacity 1.7s ease;pointer-events:none}
    .air[data-out] {opacity:0}
    .pic {position:absolute;left:0;top:0;display:block;text-align:start;border-radius:var(--radius-10);transition:transform 1.15s var(--ease-remix) var(--wait),opacity .7s ease var(--wait),visibility .7s var(--wait)}
    /* Not there for the hand either until it sets out from the middle. */
    .pic[data-hid] {opacity:0;visibility:hidden;pointer-events:none}
    .pic[data-still] {transition:none}
    .pic[data-part=core] {z-index:var(--layer-remix-core)}
    .pic:focus-visible {outline:none}
    .pic:focus-visible .face {outline:var(--focus-outline);outline-offset:var(--focus-gap)}
    .face {position:absolute;inset:0;overflow:hidden;border-radius:inherit;box-shadow:var(--shadow-remix);transition:scale .55s var(--ease-motion),box-shadow .5s}
    .pic[data-part=core] .face {box-shadow:var(--shadow-remix-core)}
    .pic[data-part=side][data-ready]:is(:hover,:focus-visible) .face {scale:1.045;box-shadow:var(--shadow-remix-near)}
    .face img {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
    .seed {filter:var(--filter-remix-seed);scale:1.12}
    .own,.melt {--reveal:-36%;mask:radial-gradient(150% 150% at var(--mx) var(--my),var(--color-stage) var(--reveal),transparent calc(var(--reveal) + 34%))}
    .own {transition:--reveal 1.5s cubic-bezier(.3,.1,.2,1) var(--wait)}
    [data-ready] .own {--reveal:100%}
    [data-part=core] .own {mask:none}
    .melt {opacity:0;transition:--reveal .55s cubic-bezier(.4,0,.6,1),opacity .55s}
    .melt[data-on] {--reveal:100%;opacity:1;transition:--reveal 1.35s cubic-bezier(.25,.1,.2,1),opacity .15s}
    .name {position:absolute;left:2px;top:calc(100% + 10px);white-space:nowrap;font-size:var(--name);font-weight:560;letter-spacing:-.01em;opacity:0;text-shadow:var(--shadow-remix-name);transition:opacity .5s}
    [data-ready] .name {opacity:.8}
    .pic:is(:hover,:focus-visible) .name {opacity:1}
    .trail {position:absolute;z-index:var(--layer-remix-way);top:1.8%;height:7.4%;translate:-50% 0;display:flex;gap:8px}
    .trail button {height:100%;aspect-ratio:var(--aspect);border-radius:var(--radius-6);background:center/cover;opacity:.72;transition:opacity .25s,scale .25s}
    .trail button:hover {opacity:1;scale:1.1}
    .tools {position:absolute;z-index:var(--layer-remix-say);translate:-50% -100%;display:flex;gap:2px;padding:3px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--color-stage) 66%,transparent);backdrop-filter:var(--backdrop-menu);opacity:0;pointer-events:none;transition:opacity .4s}
    .tools:is([data-on],:focus-within) {opacity:1;pointer-events:auto}
    .tools>* {display:flex;align-items:center;height:38px;padding:0 14px;border-radius:var(--radius-pill);font-size:var(--font-size-14-5);white-space:nowrap;transition:background .2s}
    .tools>:hover {background:color-mix(in srgb,var(--create-paper) 13%,transparent)}
    .foot {position:absolute;z-index:var(--layer-remix-say);bottom:calc(18px + var(--foot-up,0px));translate:-50% 0;display:flex;align-items:center;gap:8px;transition:bottom var(--duration-slow) var(--ease-motion)}
    .say {display:flex;align-items:center;gap:12px;width:min(430px,30cqw);height:50px;padding:0 22px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--create-panel) 68%,transparent);backdrop-filter:var(--backdrop-menu);transition:background .25s}
    .say:is(:hover,:focus-within) {background:color-mix(in srgb,var(--create-panel) 90%,transparent)}
    .say input {flex:1;min-width:0;height:100%;outline:none;font-size:var(--font-size-16)}
    .say input::placeholder {color:var(--create-muted)}
    .say span {flex:none;color:var(--create-muted);font-size:var(--font-size-14)}
    .foot>button {height:50px;padding:0 20px;border-radius:var(--radius-pill);font-size:var(--font-size-16);font-weight:560;white-space:nowrap;transition:background .2s,filter .2s}
    .foot>.go {min-width:122px;background:var(--color-accent);color:var(--color-on-accent)}
    .foot>.go:hover:enabled {filter:brightness(1.08)}
    .foot>.go[data-stop] {background:color-mix(in srgb,var(--create-paper) 14%,transparent);color:var(--create-paper)}
    .foot>.go:disabled {opacity:.45}
    .times {display:flex;align-items:center;color:var(--create-muted);font-size:var(--font-size-16);font-variant-numeric:tabular-nums;white-space:nowrap}
    .times button {width:36px;height:50px;border-radius:var(--radius-pill);font-size:var(--font-size-20);transition:color .2s,background .2s}
    .times button:hover:enabled {color:var(--create-paper);background:color-mix(in srgb,var(--create-paper) 9%,transparent)}
    .times button:disabled {opacity:.35}
    .foot>.fold {color:var(--create-muted)}
    .foot>.fold:hover {color:var(--create-paper);background:color-mix(in srgb,var(--create-paper) 9%,transparent)}
    .notice,::slotted(.notice) {position:absolute;left:50%;bottom:calc(100% + 10px);translate:-50% 0;margin:0;width:max-content;max-width:min(680px,80cqw);padding:9px 18px;border-radius:var(--radius-18);background:color-mix(in srgb,var(--create-panel) 90%,transparent);backdrop-filter:var(--backdrop-menu);color:var(--create-warning);font-size:var(--font-size-14);line-height:1.5}
    .notice button {margin-inline-start:14px;color:var(--color-accent);font-weight:600}
    @keyframes dim {from {opacity:0}}
    @keyframes breathe-in {to {filter:var(--filter-remix-seed-lit)}}
    @keyframes put-away {from {opacity:0;scale:.6}}
    @container style(--motion:full) {
      .air {animation:dim 1.7s ease}
      .seed {animation:breathe-in 2.6s ease-in-out infinite alternate}
      .trail button {animation:put-away .6s .5s backwards}
    }
    @container style(--motion:reduced) {
      .pic,.air,.face,.own,.melt,.melt[data-on],.trail button {transition-duration:0s;transition-delay:0s}
    }
  `];
}
customElements.define('awiw-image-remix',ImageRemix);
