import {LitElement,html,nothing,noChange} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as L} from '../../../shared/i18n.js';
import {catalog,related,type Model} from '../../data/library-models.ts';
import {readVersion} from '../../data/civitai-download.ts';
import {openModelDownload,closeModelDownload} from '../../parts/civitai/download-window.ts';
import type {ChooseFolder} from '../../parts/folder-field/folder-field.ts';
import {base} from '../../parts/base.ts';
import {closeBeside} from '../../parts/press-beside.ts';
import {FileActions} from '../../parts/library/file-actions.ts';
import {Records} from '../../parts/library/records.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {libraryTitle,titleStyle} from '../../parts/library/title.ts';
import {ModelPanel} from './panel.ts';
import {ModelFolders} from './folders.ts';
import {createArc,type Rect} from './arc.ts';
import {arrange,canManage,clamp,isAux,isBase,matches,pickable,title,type Family} from './catalog.ts';
import {options,strip,tray,vacant,words,back,type Outside} from './options.ts';
import {styles} from './styles.ts';

interface ModelContext{
  door:{want?:string;aux?:boolean;open?:((id:string)=>void)|null;close?:(()=>void)|null};
  toast:(text:string,opts?:{kind:string})=>void;
  chooseFolder:ChooseFolder;
  navigate:(category:string,leaf:string)=>void;
  openSearch:(q:string)=>void;
  openPrompt:(v:{positive:string;negative:string;source:string;sourceReference:{type:'model';id:string}})=>void;
  openImage:(id:string)=>void;
  openLora:(v:{modelId:string;name:string;file:string})=>void;
  onDetailChange?:(item:{type:'model';id:string}|null)=>void;
}
type Position={family:string;base?:string;at:number;id?:string};
let last:Position|undefined;
/** The models read the last time: they stand at once on the next visit, and are set again only if something changed. */
let known:Model[]|undefined;
export class ModelLibrary extends LitElement {
  static styles=[base,styles,titleStyle,fileStyle];
  context!:ModelContext;
  private life=new AbortController();
  private signal=this.life.signal;
  private data=arrange([]);
  private loaded=false;
  private failed=false;
  private selected=new Set<string>();
  private choosing=false;
  private sheet=false;
  private menu=false;
  private family?:Family;
  private baseModel?:Model;
  private detail?:{m:Model;at:number};
  private panel!:ModelPanel;
  private folders!:ModelFolders;
  private arc!:ReturnType<typeof createArc>;
  private query='';
  private hits:Model[]=[];
  private hit=0;
  private aux=0;
  private remote?:Outside;
  private revision=0;
  private timer=0;
  private records?:Records;
  private refresh=()=>{if(!this.signal.aborted)this.requestUpdate();};
  private files=new FileActions(this.signal,this.refresh,()=>void this.reload(),message=>this.context.toast(message));
  private place(){
    if(this.family)return {family:this.family.key,base:this.baseModel?.id,at:this.detail?.at??Math.round(this.arc.ring.target),id:this.detail?.m.id};
  }
  protected firstUpdated(){
    const {door,toast,chooseFolder,openImage}=this.context;
    this.panel=new ModelPanel(this.signal,this.refresh,this.reload,toast);
    this.folders=new ModelFolders(this.signal,this.refresh,this.reload,toast,chooseFolder);
    this.arc=createArc(this.renderRoot.querySelector('.library-dial')!,this.signal,{
      activate:(m,r)=>this.show(m,r),pick:m=>this.pick(m),image:openImage,
      choosing:()=>this.choosing,selected:this.selected
    });
    door.open=id=>{if(this.loaded)this.open(id);else door.want=id;};
    door.close=()=>{this.dismissRemote(true);this.leave();};
    window.addEventListener('keydown',this.keys,{signal:this.signal});
    window.addEventListener('pagehide',()=>this.panel.flush(),{signal:this.signal});
    closeBeside(this,()=>this.leave(),e=>(e.composedPath()[0] as Element).matches('.ld-ring,.ld-stage'),()=>!this.detail||this.menu||this.sheet||!!this.folders.shown||!!this.remote);
    void this.reload();
  }
  disconnectedCallback(){
    if(this.family)last={...this.place()!,id:undefined};
    this.panel?.reset();this.life.abort();clearTimeout(this.timer);
    const {door}=this.context;door.open=door.close=null;
    closeModelDownload();super.disconnectedCallback();
  }
  private reload=async(again=false)=>{
    const revision=++this.revision;
    clearTimeout(this.timer);
    const {door}=this.context,standing=!this.loaded&&!door.want&&!door.aux?known:undefined;
    if(standing)this.stand(standing);
    try{
      const {items,refreshing}=await catalog(this.signal);if(this.signal.aborted||revision!==this.revision)return;
      if(!(standing||again)||JSON.stringify(items)!==JSON.stringify(this.data.items))this.stand(items);
      known=this.data.items;
      if(refreshing){
        const check=()=>{this.timer=window.setTimeout(()=>{if(this.choosing||(this.renderRoot as ShadowRoot).activeElement?.closest('.ld-note'))check();else void this.reload(true);},3000);};check();
      }
    }catch(e){if(!this.loaded)this.failed=true;else if(!this.signal.aborted)this.context.toast((e as Error).message,{kind:'error'});}
    this.refresh();
  };
  private stand(items:Model[]){
    const first=!this.loaded,at=first?last:this.place();
    this.panel.reset();this.loaded=true;this.failed=false;
    this.selected.clear();this.choosing=false;this.data=arrange(items);
    this.family=this.baseModel=this.detail=undefined;
    const {groups,fams,byId}=this.data;
    const keep=at&&fams.get(at.family),family=keep||groups[0];
    if(family)this.browse(family,keep&&at?.base?byId.get(at.base):undefined,undefined,keep?at?.at:undefined);
    else {this.arc.set([],'lora');this.arc.count.textContent='';}
    this.match();
    if(at?.id){
      const m=byId.get(at.id);
      if(m&&!isAux(m))this.show(m,undefined,true);else this.context.onDetailChange?.(null);
    }
    const {door}=this.context,want=door.want;door.want='';
    if(door.aux){door.aux=false;this.auxiliary();}
    if(want)this.open(want);
    else if(first&&/[?&]civitai=sync\b/.test(location.hash))this.shed();
  }
  private browse(f:Family,b?:Model,r?:Rect,at?:number,silent=false){
    const base=b&&f.bases.includes(b)?b:f.bases[0];
    const changed=this.family!==f||this.baseModel!==base||!!this.detail;
    if(this.detail&&!silent)this.context.onDetailChange?.(null);
    this.panel.reset();this.family=f;this.baseModel=base;this.detail=undefined;
    if(changed)this.arc.hero(base,r,f.name+'\n'+L('베이스 없음','No base model'));
    this.arc.set(f.loras,'lora',clamp(at??Math.min(6,Math.floor((f.loras.length-1)/2)),0,Math.max(0,f.loras.length-1)));
    if(!f.loras.length)this.arc.count.textContent=L('로라 없음','No LoRAs');
    this.refresh();
    void this.updateComplete.then(()=>{
      const strip=this.arc.strip,on=strip.querySelector<HTMLElement>('.ld-sb.is-on');
      if(on)strip.scrollLeft=on.offsetLeft-strip.clientWidth/2+27;
    });
  }
  private show(m:Model,r?:Rect,quiet=false){
    const f=this.data.fams.get(m.family);if(!f)return;
    const base=isBase(m),at=f.loras.indexOf(m);
    if(this.family!==f||base&&this.baseModel!==m||this.detail)this.browse(f,base?m:this.baseModel,undefined,base?undefined:at,true);
    const d=this.detail={m,at:base?Math.round(this.arc.ring.target):at};
    if(!base)this.arc.hero(m,r);
    this.panel.open(m);this.arc.set([],'pic');this.arc.count.textContent=L('찾는 중…','Looking…');
    if(!quiet)this.context.onDetailChange?.({type:'model',id:m.id});
    this.refresh();
    void related(m.id,this.signal).then(data=>{
      if(this.signal.aborted||d!==this.detail)return;
      const list=data.items||[];
      if(list.length)this.arc.set(list,'pic',Math.min(3,Math.floor(list.length/2)),data.total||list.length);
      else {this.arc.set(Array.from({length:5},()=>({id:''})),'ghost',2,0);this.arc.count.textContent=L('아직 없어요','None yet');}
    },()=>{if(d===this.detail)this.arc.count.textContent='';});
  }
  private leave(){if(this.detail&&this.family)this.browse(this.family,this.baseModel,undefined,this.detail.at);}
  private open=(id:string)=>{
    if(this.detail?.m.id===id)return;
    // A version of Civitai that is here already opens as the person's own.
    const m=this.data.byId.get(id)||this.data.items.find(item=>'civitai:'+item.civitai?.version?.id===id);
    if(m){
      this.dismissRemote(true);
      if(!isAux(m))return this.show(m,undefined,true);
      this.auxiliary();this.panel.expand(m);
      void this.updateComplete.then(()=>this.renderRoot.querySelector('[data-ld-aux="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'center'}));
    }else if(/^civitai:[1-9]\d*$/.test(id)){
      this.query='';this.match();
      const r:Outside={};this.remote=r;this.refresh();
      void readVersion(Number(id.slice(8)),this.signal).then(v=>{r.version=v;},e=>{r.error=e.message;}).finally(this.refresh);
    }else this.context.toast(L('이 모델은 라이브러리에 없어요','This model is not in your library'));
  };
  private dismissRemote(quiet=false){
    if(!this.remote)return;this.remote=undefined;this.refresh();
    if(!quiet)this.context.onDetailChange?.(null);
  }
  private match(){
    const q=this.query.trim();
    this.hits=q?this.data.items.filter(m=>!isAux(m)&&matches(q,m)):[];
    this.aux=q?this.data.aux.filter(m=>matches(q,m)).length:0;this.hit=0;this.arc.search(this.hits);
  }
  private go(i:number){
    const n=this.hits.length;if(!n)return;
    this.hit=(i+n)%n;
    const m=this.hits[this.hit],f=this.data.fams.get(m.family)!;
    if(isBase(m))this.browse(f,m);
    else if(f===this.family&&!this.detail)this.arc.turn(f.loras.indexOf(m));
    else this.browse(f,this.baseModel,undefined,f.loras.indexOf(m));
    this.refresh();
  }
  private search(q:string){this.dismissRemote();this.query=q;this.match();this.go(0);this.refresh();}
  private closeSheet(){this.sheet=false;this.panel.auxOpen='';this.folders.close();}
  private auxiliary(q=''){this.closeSheet();this.panel.q=q;this.sheet=true;this.refresh();}
  private shed(){this.sheet=false;this.folders.open();}
  private get available(){return this.family?.loras.filter(pickable)||[];}
  private picking(on:boolean){
    if(on)this.leave();else this.selected.clear();
    this.choosing=on;this.refresh();this.arc.kick();
  }
  private pick(m:Model){
    if(!pickable(m))return this.context.toast(L('파일이 없거나 앱이 관리하는 모델은 고를 수 없어요','A model with no file, or one the app manages, cannot be picked'));
    if(this.selected.has(m.id))this.selected.delete(m.id);else this.selected.add(m.id);
    this.picking(true);
  }
  private get gone(){return this.data.items.filter(m=>m.availability==='missing'&&canManage(m));}
  private file(action:string,list:Model[]){
    if(!list.length)return;
    if(action==='record'){
      this.records=new Records(list,this.signal,this.refresh,(ids,close)=>{
        if(close)this.records=undefined;if(ids.size)void this.reload();this.refresh();
      },'model');this.refresh();
    }else this.files.open(action==='move',list.map(m=>({kind:'model',assetId:m.id,name:m.name,file:m.file,path:m.path})));
  }
  private keys=(e:KeyboardEvent)=>{
    if(e.defaultPrevented||this.renderRoot.querySelector('dialog[open]'))return;
    const target=e.composedPath()[0] as HTMLElement;
    if(e.key==='Escape'){
      if(this.menu)this.menu=false;
      else if(this.sheet||this.folders.shown)this.closeSheet();
      else if(this.remote)this.dismissRemote();
      else if(this.choosing)this.picking(false);
      else if(target.matches?.('[data-ld-memo],[data-ld-strength]'))target.blur();
      else if(this.detail)this.leave();
      else if(this.query)this.search('');
      else return;
      e.preventDefault();this.refresh();return;
    }
    if(e.key==='Enter'&&this.hits.length&&target.matches?.('.ld-find input')){this.go(this.hit+(e.shiftKey?-1:1));e.preventDefault();return;}
    if(target.closest?.('input,textarea,select,[contenteditable]'))return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft')this.arc.turn(Math.round(this.arc.ring.target)+(e.key==='ArrowRight'?1:-1));
  };
  private act(e:MouseEvent){
    const t=e.target as HTMLElement,b=t.closest('button'),ds=b?.dataset||{},a=ds.ldAct||'',id=ds.id||'';
    const {byId,fams}=this.data,m=id?byId.get(id):this.detail?.m,app=this.context;
    if(t.closest('.ld-show')){
      const act=ds.ldShowDo;if(!act&&!t.matches('.ld-show'))return;
      this.menu=false;this.refresh();
      if(act==='fam'){const f=fams.get(ds.f||'');if(f)this.browse(f,this.baseModel);}
      else if(act==='aux')this.auxiliary();
      else if(act==='folders')this.shed();
      else if(act==='pick')this.picking(true);
      return;
    }
    if(t.closest('.ld-hero-card')&&!this.detail&&this.baseModel)return this.show(this.baseModel);
    if(t.closest('.ld-back'))return this.leave();
    if(b?.matches('.ld-sb')&&ds.f)return this.browse(fams.get(ds.f)!,byId.get(id),this.arc.local(b.getBoundingClientRect()));
    const bar=t.closest('.ld-scrub-bar');
    if(bar){const r=bar.getBoundingClientRect();return this.arc.turn(Math.round((e.clientX-r.left)/r.width*(this.arc.ring.list.length-1)));}
    if(ds.ldWord||ds.ldPath){
      void navigator.clipboard?.writeText(ds.ldWord||ds.ldPath!).then(()=>app.toast(ds.ldWord?L('복사했어요','Copied'):L('경로를 복사했어요','Path copied')),
        ()=>app.toast(L('복사하지 못했어요','Could not copy'),{kind:'error'}));return;
    }
    if(ds.ldAux)return this.panel.expand(byId.get(ds.ldAux)!);
    if(ds.ldOpen){this.closeSheet();return this.open(ds.ldOpen);}
    if(b&&(ds.ldMode||ds.ldPurpose))return this.panel.choice(b);
    if(b&&b.matches('[data-ld-shed-do],[data-ld-found-add],[data-ld-inner-go],[data-ld-inner-flip],[data-ld-act^="folder-"]'))return void this.folders.action(b);
    switch(a){
      case 'folders':return this.shed();
      case 'gone-records':return this.file('record',this.gone);
      case 'pick':return this.picking(!this.choosing);
      case 'pick-end':return this.picking(false);
      case 'pick-all':{
        const list=this.available,all=list.every(x=>this.selected.has(x.id));
        for(const x of list)if(all)this.selected.delete(x.id);else this.selected.add(x.id);
        return this.picking(true);
      }
      case 'pick-move':case 'pick-delete':return this.file(a.slice(5),[...this.selected].map(k=>byId.get(k)!));
      case 'sheet':return this.auxiliary();
      case 'aux-found':return this.auxiliary(this.query.trim());
      case 'sheet-close':return this.closeSheet();
      case 'remote-get':if(this.remote?.version)openModelDownload({version:this.remote.version,chooseFolder:app.chooseFolder,toast:app.toast,navigate:app.navigate,openOwned:this.open});return;
      case 'remote-close':return this.dismissRemote();
      case 'civitai':return app.openSearch(this.query.trim());
    }
    if(!m||!a)return;
    if(a==='move'||a==='delete'||a==='record')return this.file(a,[m]);
    if(a==='prompt')return app.openPrompt({positive:(m.triggerWords||[]).filter(w=>typeof w==='string').join(', '),negative:'',source:title(m)+' · '+L('트리거 단어','Trigger words'),sourceReference:{type:'model',id:m.id}});
    if(a==='lora')return app.openLora({modelId:m.id,name:title(m),file:m.file});
    void this.panel.action(a,m);
  }
  private found(){
    const n=this.hits.length,aux=this.aux;
    if(!this.query.trim())return nothing;
    if(!n&&!aux)return L('없어요','Not here');
    const a=n?L(`${this.hit+1} / ${n}개 있어요`,`${this.hit+1} of ${n} here`)+(n>1?L(' · Enter 다음',' · Enter for next'):''):'';
    return html`${a}${aux?html`${n?' · ':''}<button type="button" data-ld-act="aux-found">${n?L(`보조 ${aux}`,`${aux} auxiliary`):L(`보조 모델에 ${aux}개 있어요`,`${aux} among auxiliary models`)}</button>`:nothing}`;
  }
  render(){
    const {groups,aux,items}=this.data,m=this.detail?.m,f=this.family,b=this.baseModel;
    const absent=!!(this.remote||this.query.trim()&&!this.hits.length&&!this.aux),folders=this.folders?.shown;
    return html`<div class=${'library-dial'+(this.choosing?' is-picking':'')} @click=${this.act}>
      <div class=${'ld-stage'+(m?' is-detail':'')+(absent?' is-vacant':'')}>
      <div class="ld-tint"></div><div class="ld-glow"></div><div class="ld-arc"></div>
      ${this.loaded?nothing:html`<p class="ld-loading">${this.failed?L('모델을 불러오지 못했어요','Could not bring your models'):L('모델을 불러오는 중…','Bringing your models…')}</p>`}
      <div class="ld-ring"></div><div class="ld-hero"></div>
      <div class="ld-hero-text">${this.loaded?words(f,b,m):nothing}</div>
      <button type="button" class="ld-back" ?inert=${!m}>${m&&f?back(f,b,m):noChange}</button>
      <aside class="ld-panel">${m?keyed(m.id,this.panel.view(m)):nothing}</aside>
      <header class="ld-top"><label class="ld-find"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" .value=${this.query} @input=${(e:Event)=>this.search((e.target as HTMLInputElement).value)} placeholder="${L('있는지 찾아보기 — 이름, 트리거 단어', 'Is it here? — name, trigger word')}" autocomplete="off" spellcheck="false" aria-label="${L('모델 찾기', 'Find a model')}"><span class="ld-find-n" data-ld-found>${this.found()}</span></label></header>
      <div class="ld-side"><button type="button" class=${this.choosing?"is-on":""} data-ld-act="pick">${L('고르기', 'Pick')}</button><button type="button" data-ld-act="sheet">${L('보조 모델', 'Auxiliary models')} <i data-ld-aux-n>${this.loaded?aux.length:""}</i></button><button type="button" data-ld-act="folders">${L('폴더 관리', 'Folders')}</button></div><div class=${this.choosing?"ld-tray is-on":"ld-tray"}>${this.choosing?tray(this.selected.size,this.available,this.selected):nothing}</div>
      <div class="ld-scrub"><span data-ld-what>${m?L('이 모델로 만든 그림','Pictures made with this model'):f?html`<b>${f.name}</b> ${L('로라','LoRAs')}`:nothing}</span><div class="ld-scrub-bar"><i data-ld-dot></i></div><span class="ld-scrub-n" data-ld-count></span></div>
      <nav class="ld-strip" aria-label=${L('베이스 모델','Base models')}>${strip(groups,f,b)}</nav>
      <div class=${'ld-vacant'+(absent?' is-on':'')}>${absent?vacant(this.query.trim(),this.remote):nothing}</div>
      <aside class=${'ld-sheet'+(this.sheet||folders?' is-on':'')} aria-label=${L('보조 모델','Auxiliary models')}>
      ${folders?this.folders.view(this.gone):this.sheet?this.panel.aux(this.data):nothing}</aside></div>
      ${libraryTitle(L('라이브러리 · 모델','Library · Models'),L('무엇을 볼지 고르기','Choose what to show'),()=>{this.menu=true;this.refresh();},this.loaded?(items.length-aux.length).toLocaleString():'','ld-crumb')}
      <div class=${'ld-show'+(this.menu?' is-on':'')}>${this.menu?options(groups,f,aux.length):nothing}</div>
    </div>${this.files.view()}${this.records?.view()}`;
  }
}
customElements.define('awiw-library-models',ModelLibrary);
