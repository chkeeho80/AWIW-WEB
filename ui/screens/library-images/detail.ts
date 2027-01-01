import {html,svg,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as L,t} from '../../../shared/i18n.js';
import '../../../shared/locales/model-blend.js';
import {blendText} from '../../../shared/model-blend.js';
import {original,thumbnail,pictureRecord,changePicture,type Shelves,type ImageDetail} from '../../data/library-media.ts';
import {clamp,H,modelLabel,pictureDay,type Picture,type View} from './camera.ts';
import type {FileActions} from '../../parts/library/file-actions.ts';
import {moreActions} from './more.ts';
import type {Selection} from './selection.ts';
import type {Desk} from './desk.ts';
import type {ImageActions} from './index.ts';
import {Links} from '../../parts/library/links.ts';
import {Notes,sizeNote} from './notes.ts';
import {PictureWay} from './way.ts';
import {Unseen} from '../../parts/library/unseen.ts';
import {toClipboard} from '../../parts/clipboard.ts';
import {DEFAULT_WAY,enlargedSize} from '../../../shared/image-enlarge.js';
import {enlargeWays,finishEnlarge,startEnlarge,stopEnlarge,wayOptions,type Way} from '../../data/image-enlarge.ts';
import '../../parts/word-menu/word-menu.ts';
import '../../parts/large-picture.ts';
import type {LargePicture} from '../../parts/large-picture.ts';

const paths={
  "remix": "M4 12a8 8 0 0 1 13.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16M4 20v-4h4",
  "say": "M4 5h16v11h-8l-4 4v-4H4z",
  "edit": "M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4",
  "video": "M4 6h11v12H4zM15 10l5-3v10l-5-3",
  "favorite": "m12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z",
  "more": "M6 12h.01M12 12h.01M18 12h.01"
};
type Action=keyof typeof paths|'enlarge';
type Visit={unit:Picture; id:string; before:View; asked:boolean; arrived:boolean; settled:boolean;
  sameDay:Picture[]; sameModel:Picture[]; record?:ImageDetail; notes?:Notes; links:Links; way:PictureWay; look?:string; looking?:boolean};

export class Detail {
  private desk:Desk;
  private app:ImageActions;
  private visit?:Visit;
  private shelves:Shelves;
  private pick:Selection;
  private files:FileActions;
  private more=false;
  private life:AbortSignal;
  private update:()=>void;
  private find:(q:string)=>void;
  private saving=new Set<string>();
  private frame=0;
  private observer:ResizeObserver;
  private unseen:Unseen;
  private anchor?:HTMLElement;
  private writing=false;

  private ways:Way[]=[];
  /** What is being made larger, by picture; the id of its job once it is known, and of the new picture once it is there. */
  private larger=new Map<string,{job?:string;made?:string}>();

  constructor(desk:Desk,app:ImageActions,shelves:Shelves,pick:Selection,files:FileActions,signal:AbortSignal,update:()=>void,find:(q:string)=>void){
    this.shelves=shelves;this.pick=pick;this.files=files;
    this.desk=desk;this.app=app;this.life=signal;this.update=update;this.find=find;
    this.observer=new ResizeObserver(()=>this.place());
    this.unseen=new Unseen(update,(message,failed)=>app.toast?.(message,failed?{kind:'error'}:undefined),signal);
    desk.onBack=fly=>this.back(fly);
    desk.onLarge=()=>this.large();
    desk.onResize=()=>{
      const v=this.visit;
      if(!v)return;
      if(!v.arrived)this.approach(v);
      else{desk.camera.view=this.box(v.unit).target;this.update();}
    };
    signal.addEventListener('abort',()=>this.clear(),{once:true});
  }

  get inDialog(){return this.visit?.links.inDialog;}
  get active(){return !!this.visit;}
  get settled(){return this.visit?.settled;}
  get before(){return this.visit?.before;}
  get current(){return this.settled?this.visit?.id:undefined;}
  get asked(){return this.visit?.asked;}
  private clear(){
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.more=false;
    this.visit?.links.dispose();
    this.visit=undefined;this.anchor=undefined;this.writing=false;
    this.desk.tiles.focus=undefined;
  }

  private box(p:Picture){
    const {width,height}=this.desk.camera;
    const k=Math.min((height-230)/H,width*.4/p.w),w=p.w*k,h=H*k;
    const x=Math.max(64,width*.25-w/2),y=Math.max(96,(height-h)/2-16);
    return {x,y,w,h,target:{k,x:x-p.x*k,y:y-p.y*k}};
  }

  open(unit:Picture,asked=false,instant=false){
    const c=this.desk.camera,prior=this.visit,before=prior?.before||{...c.view};
    if(prior?.unit===unit){if(asked)prior.asked=true;return;}
    this.clear();
    const id=c.data.ids[unit.i],links=new Links({id,name:'',file:c.data.files[unit.i]},{
      update:this.update,open:this.app.openModel?id=>{this.app.remember();this.app.openModel?.(id);}:undefined,preview:this.app.previewUrl,
      notify:(message,failed)=>this.app.toast?.(message,failed?{kind:'error'}:undefined)
    });
    const way=new PictureWay(id,{update:()=>{if(this.visit===v)this.update();},show:this.app.show,look:peer=>{if(this.visit===v){if(peer)v.look=peer;v.looking=!!peer;this.update();}}});
    const v:Visit={unit,links,id,way,asked:asked||!!prior?.asked,before,arrived:false,settled:false,sameDay:[],sameModel:[]};
    this.visit=v;
    this.desk.tiles.hover=undefined;
    this.desk.tiles.focus=unit;
    this.update();
    this.approach(v,instant);
  }

  private approach(v:Visit,instant=false){
    const c=this.desk.camera,cam=c.view,{target}=this.box(v.unit);
    const arrive=()=>{
      if(this.visit!==v)return;
      const i=v.unit.i,data=c.data,day=new Date(data.t[i]*1000).toDateString();
      const model=data.model[i],hasModel=!!data.models[model];
      for(const p of c.units){
        if(p===v.unit)continue;
        if(hasModel&&v.sameModel.length<7&&data.model[p.i]===model)v.sameModel.push(p);
        if(v.sameDay.length<7&&new Date(data.t[p.i]*1000).toDateString()===day)v.sameDay.push(p);
        if((!hasModel||v.sameModel.length===7)&&v.sameDay.length===7)break;
      }
      v.arrived=true;
      this.update();
      this.frame=requestAnimationFrame(()=>{this.frame=requestAnimationFrame(()=>{
        if(this.visit===v){v.settled=true;this.update();}
      });});
      void this.read(v);
    };
    if(instant){c.view=target;this.desk.schedule();arrive();return;}
    const far=Math.abs(Math.log(target.k/cam.k))+Math.hypot(target.x-cam.x,target.y-cam.y)/900;
    this.desk.fly(target,clamp(520+far*170,620,1250),true,arrive);
  }

  private large(){
    const v=this.visit,root=this.desk.canvas.getRootNode() as ShadowRoot,hero=root.querySelector<HTMLImageElement>('.lt-hero');
    if(!v?.settled||!hero)return;
    const {data}=this.desk.camera,i=v.unit.i;
    root.querySelector<LargePicture>('awiw-large-picture')!.show({src:original(v.id),name:data.files[i],width:hero.naturalWidth||data.w[i],height:hero.naturalHeight||data.h[i],from:hero.getBoundingClientRect()});
  }

  back(fly=true,notify=true){
    const v=this.visit;
    if(!v)return;
    this.clear();
    if(fly){
      const c=this.desk.camera,k=c.view.k*.42,p=v.unit;
      this.desk.fly(!v.asked&&v.before.k<c.view.k*.8?v.before:{k,x:c.width/2-(p.x+p.w/2)*k,y:c.height/2-(p.y+H/2)*k},760,false);
    }else this.desk.schedule();
    this.update();
    if(notify&&v.asked)this.app.door?.closed?.();
  }

  closeMore=()=>{
    if(!this.more)return false;
    this.more=false;this.update();return true;
  };

  private async read(v:Visit){
    const notify=(s:string,failed=false)=>{if(!this.life.aborted)this.app.toast?.(s,failed?{kind:'error'}:undefined);};
    try{
      const record=await pictureRecord(v.id);
      if(this.visit!==v)return;
      v.record=record;
      v.links.replace(record);
      v.notes=new Notes(record,()=>{if(this.visit===v)this.update();},notify);
      if(typeof record.favorite==='boolean'&&!this.saving.has(v.id))this.star(v,record.favorite);
      this.update();
      void v.way.read(this.life);
      await this.shelves.read();
    }catch(e){if(this.visit===v)notify((e as Error).message,true);}
  }

  private star(v:Visit,add:boolean){
    const favorites=this.desk.camera.favorites;
    if(add)favorites.add(v.unit.i);else favorites.delete(v.unit.i);
    this.desk.schedule();
  }

  private async act(v:Visit,action:Action){
    if(action==='more'){if(v.record){this.more=!this.more;this.update();}return;}
    this.closeMore();
    const c=this.desk.camera,id=v.id,payload={assetId:id,name:c.data.files[v.unit.i]};
    try{
      switch(action){
        case 'remix':await this.app.openRemix?.(payload);break;
        case 'say':await this.app.openFix?.(payload);break;
        case 'edit':await this.app.openImage?.(payload);break;
        case 'video':await this.app.openVideo?.(payload);break;
        case 'enlarge':await this.enlarge(v);break;
        case 'favorite':{
          if(this.saving.has(id))return;
          const favorite=!c.favorites.has(v.unit.i);
          this.saving.add(id);
          try{
            await changePicture(id,'favorite',{favorite});
            if(!this.life.aborted){this.star(this.visit?.id===id?this.visit:v,favorite);this.update();}
          }finally{this.saving.delete(id);}
        }
      }
    }catch(e){if(!this.life.aborted)this.app.toast?.((e as Error).message,{kind:'error'});}
  }

  /** A 4K copy beside the original. Pressed again it stops; once made, it opens the copy. */
  private async enlarge(v:Visit,way=DEFAULT_WAY){
    const {id}=v,known=this.larger.get(id);
    if(known?.made){this.app.show(known.made);return;}
    if(known){if(known.job)await stopEnlarge(known.job);return;}
    const mine:{job?:string;made?:string}={};
    this.larger.set(id,mine);this.update();
    try{
      const job=await startEnlarge({assetId:id,enlarge:{target:'4k',way}});
      mine.job=job.id;this.update();
      const made=await finishEnlarge(job,this.life);
      if(made){mine.made=made.assetId;this.app.toast?.(L('4K 그림을 만들었어요 · ','4K picture made · ')+made.width+' × '+made.height);}
    }finally{if(!mine.made)this.larger.delete(id);if(!this.life.aborted)this.update();}
  }
  private async readWays(){
    if(this.ways.length)return;
    try{this.ways=await enlargeWays(this.life);this.update();}
    catch(e){if(!this.life.aborted)this.app.toast?.((e as Error).message,{kind:'error'});}
  }
  /** Beside it, the other ways for those who want one. */
  private otherWays(v:Visit){
    return html`<span class="lt-ways" data-lt-act="ways" @pointerenter=${()=>this.readWays()} @focusin=${()=>this.readWays()}>
      <awiw-word-menu quiet label="▾" .name=${L('다른 방법으로 키우기','Enlarge another way') as string} .options=${wayOptions(this.ways)}
        @awiw-pick=${(e:CustomEvent<{value:string}>)=>this.enlarge(v,e.detail.value).catch((x:Error)=>{if(!this.life.aborted)this.app.toast?.(x.message,{kind:'error'});})}></awiw-word-menu></span>`;
  }

  private actions(v:Visit){
    const large=this.larger.get(v.id),{data}=this.desk.camera,i=v.unit.i;
    // A picture that is 4K already has nothing to be enlarged to.
    const offered=large||enlargedSize({width:data.w[i],height:data.h[i]},'4k');
    const states:Record<Action,string>={
      remix:L('변주','Variations'),say:L('말로 고치기','Change by words'),edit:L('다듬기','Touch up'),video:L('영상으로','To video'),
      enlarge:large?.made?L('4K 그림 보기','See the 4K picture'):large?L('키우는 중 · 멈추기','Enlarging · stop'):L('4K로 키우기','Make it 4K'),
      favorite:L('즐겨찾기','Favourite'),more:L('더 보기','More')
    };
    const star=this.desk.camera.favorites.has(v.unit.i);
    return (Object.keys(states) as Action[]).filter(k=>k!=='enlarge'||offered).map(k=>html`<button type="button" data-lt-act=${k}
      class=${k==='remix'?'is-primary':(k==='favorite'&&star||k==='more'&&this.more||k==='enlarge'&&large)?'is-on':k==='more'&&!v.record||k==='enlarge'&&large&&!large.job?'is-wait':''}
      aria-label=${states[k]} @click=${()=>this.act(v,k)}>${k==='enlarge'?html`<b>${large?.made?L('4K 보기','See 4K'):large?L('멈추기','Stop'):'4K'}</b>`:html`<svg viewBox="0 0 24 24" aria-hidden="true">${svg`<path d=${paths[k as keyof typeof paths]}/>`}</svg>`}<span>${states[k]}</span></button>${k==='enlarge'&&!large?this.otherWays(v):nothing}`);
  }

  private settings(d:ImageDetail,negative:string){
    const blend=d.blend&&blendText(d.blend);
    const list=(d.metadata?.parameters||[]).filter(p=>p?.label&&p.label.toLowerCase()!=='size'&&p.value!==''&&p.value!=null);
    const bytes=Number(d.size)||0,size=bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':bytes?Math.round(bytes/1024)+' KB':'';
    const file=[d.format?.toUpperCase(),size,d.hasWorkflow||d.summary?.hasWorkflow?L('워크플로 있음','Has workflow'):'',d.path].filter(Boolean).join(' · ');
    return html`<section data-lt-set style="--d:.1s">
      <h2><em>${L('만든 설정','Settings')}</em>${list.length||blend?'':' · '+L('이 그림에는 기록된 설정이 없어요','none recorded in this picture')}${list.length?html`<button type="button" data-lt-act="copy-settings" @click=${async()=>{
        const copied=await toClipboard(list.map(p=>p.label+': '+p.value).join(', '));
        this.app.toast?.(copied?L('설정을 복사했어요','Settings copied'):L('복사하지 못했어요','Could not copy'),copied?undefined:{kind:'error'});}}>${L('복사','Copy')}</button>`:nothing}</h2>
      ${blend?html`<p class="lt-neg" title=${blend}><b>${t('modelBlend.name')}</b>${blend}</p>`:nothing}
      ${list.length?html`<div class="lt-params">${list.map(p=>html`<span><b>${p.label}</b>${p.value}</span>`)}</div>`:nothing}
      ${negative?html`<p class="lt-neg" title=${negative}><b>${L('빼는 것','Negative')}</b>${negative}</p>`:nothing}
      <p class="lt-path" title=${d.path||''}><b>${L('파일','File')}</b>${file}</p>
    </section>`;
  }

  private neighbor(list:Picture[],title:string,label:string,delay:number){
    if(!list.length)return nothing;
    const {data}=this.desk.camera;
    return html`<section style=${'--d:'+delay+'s'}><h2><em>${title}</em>${label}</h2>
      <div class="lt-row">${list.map(p=>html`<button class="lt-pic" type="button" style="--kh:84px" @click=${()=>this.open(p)}>
        <img src=${thumbnail(data.ids[p.i])} alt=${data.files[p.i]} loading="lazy" style=${'aspect-ratio:'+(data.w[p.i]||1)+'/'+(data.h[p.i]||1)}></button>`)}</div>
    </section>`;
  }

  tint(){
    return html`<div class="lt-tint" style=${this.visit?'background-image:url("'+thumbnail(this.visit.id)+'")':''}></div>`;
  }
  view(){
    const v=this.visit;
    return html`<button type="button" class="lt-back" ?inert=${!v} @click=${()=>this.back()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>${L('물러나기','Step back')}</button>
      ${v?.arrived?keyed(v,this.body(v)):nothing}`;
  }

  private body(v:Visit){
    const c=this.desk.camera,{data}=c,i=v.unit.i,{x,y,w,h}=this.box(v.unit);
    const left=x+w+96,day=pictureDay(data.t[i]),name=modelLabel(data,i);
    const n=v.notes,own=n?.text||'',text=own||(n?v.way.words:''),words=(text||data.files[i].replace(/\.[a-z0-9]+$/i,'').replace(/[_-]+/g,' ')).trim().split(/\s+/);
    const rows=Number(!!v.sameDay.length)+Number(!!v.sameModel.length);
    const space=clamp((c.height-276-50-84-114*rows)/Math.max(1,rows),20,50);
    return html`<img class="lt-hero" alt=${data.files[i]} draggable="false" src=${original(v.id)}
      @load=${(e:Event)=>(e.target as HTMLElement).classList.add('is-in')}
      style=${`left:${x}px;top:${y}px;width:${w}px;height:${h}px`}>
      ${v.look?html`<img class=${v.looking?'lt-was is-on':'lt-was'} alt="" draggable="false" src=${original(v.look)} style=${`left:${x}px;top:${y}px;width:${w}px;height:${h}px`}>`:nothing}
      <div class="lt-acts" style=${`left:${x}px;top:${y+h+18}px`}>${this.actions(v)}
        <div class=${this.more?'lt-more is-open':'lt-more'}>${this.more&&v.record?moreActions(v.record,v.unit,v.notes,
          this.desk.tiles.selected.has(i),this.app,this.pick,this.files,this.closeMore,this.life,this.unseen):nothing}</div></div>
      <div class=${n?.editing?'lt-about is-rewriting':n?.full?'lt-about is-full':'lt-about'}
        style=${`left:${left}px;width:${Math.max(260,c.width-left-60)}px`}>
        <div class="lt-file">${data.folders[data.folder[i]]} · ${data.files[i]}${text?html`<b> · ${own?L('프롬프트','Prompt'):L('되살린 글 · 저장된 워크플로에서','Recovered · from its workflow')}</b>`:nothing}</div>
        <div class="lt-facts"><span><b>${L('크기','Size')}</b>${data.w[i]} × ${data.h[i]}</span><span><b>${L('만든 날','Made')}</b>${day}</span></div>
        <h1 class=${text?'is-said':''} title=${text}>${n?.full?text:words.slice(0,text?30:14).map((word,j)=>html`<span
          style=${'transition-delay:'+(text?j*.02:.1+j*.04)+'s'}>${word}&nbsp;</span>`)}${!n?.full&&text&&words.length>30?html`<span>…</span>`:nothing}</h1>
        ${n?.prompt(()=>{if(this.visit===v)void this.read(v);},text)}
      </div>
      <div class="lt-kin" style=${`left:${left}px;width:${Math.max(260,c.width-left-40)}px;--space:${space}px`}>
        ${v.way.view()}
        ${v.links.view(name,!!data.models[data.model[i]])}
        ${v.record&&n?this.settings(v.record,n.negative):nothing}
        ${n?.mine(this.shelves,this.find)}
        ${this.neighbor(v.sameModel,L('같은 모델','Same model'),L('로 만든 다른 그림 — 누르면 그 자리로 가요',' — other pictures; click to fly there'),.2)}
        ${this.neighbor(v.sameDay,L('같은 날','Same day'),' · '+day,v.sameModel.length?.3:.2)}
      </div>`;
  }

  sync(root:ParentNode){
    const v=this.visit;
    if(!v?.arrived)return;
    const panel=root.querySelector<HTMLElement>('.lt-kin')!;
    const key=root.querySelector<HTMLElement>('.lt-acts')!;
    if(this.anchor!==panel){
      this.anchor=panel;
      this.observer.observe(root.querySelector('.lt-about')!);
    }
    const note=panel.querySelector<HTMLTextAreaElement>('[data-lt-note]');
    if(note)sizeNote(note);
    for(const section of panel.children)this.observer.observe(section);
    key.classList.remove('is-tight');
    const buttons=[...key.querySelectorAll<HTMLElement>('[data-lt-act]')];
    const tight=buttons.reduce((sum,b)=>sum+b.offsetWidth+8,-8)>this.box(v.unit).w+84;
    key.classList.toggle('is-tight',tight);
    for(const b of buttons)b.title=tight?b.getAttribute('aria-label')||'':'';
    if(this.more){
      const b=buttons[buttons.length-1];
      key.querySelector<HTMLElement>('.lt-more')!.style.left=Math.max(0,Math.min(b.offsetLeft+b.offsetWidth,this.box(v.unit).w+60)-400)+'px';
    }
    this.place();
    if(v.notes?.editing&&!this.writing)root.querySelector<HTMLTextAreaElement>('.lt-rewrite textarea')?.focus();
    this.writing=!!v.notes?.editing;
  }

  private place(){
    const v=this.visit,kin=this.anchor,about=kin?.previousElementSibling as HTMLElement;
    if(!v||!kin||!about)return;
    const box=this.box(v.unit),height=this.desk.camera.height,n=v.notes;
    const base=n?.editing?about.offsetHeight+124:(n?.text||v.way.words)?n?.full?366:306:Math.max(276,about.offsetHeight+120);
    kin.style.maxHeight='none';
    const total=base-96+kin.scrollHeight,room=height-112;
    const shift=total<room?Math.round(clamp(box.y+box.h/2-(96+total/2),0,room-total)):0;
    about.style.top=96+shift+'px';
    kin.style.top=base+shift+'px';
    kin.style.maxHeight=Math.max(160,height-base-shift-16)+'px';
  }
}
