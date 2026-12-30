import {LitElement,html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {getTrack,tracks,watchTracks,type Track,type TrackInfo,type Medium} from '../../data/library-tracks.ts';
import {batch,collections,changePicture,listNow,type Collection} from '../../data/library-media.ts';
import {FileActions} from './file-actions.ts';
import {Folders,type FolderContext} from './folders.ts';
import {Filters} from './filters.ts';
import {Records} from './records.ts';
import {libraryTitle} from './title.ts';

type Target={assetId:string;name:string};
export interface MediaContext extends FolderContext{
  door:{want?:string;open?:((id:string)=>void)|null;close?:(()=>void)|null};
  onDetailChange?:(value:{type:Medium;id:string}|null,options?:{replace:boolean})=>void;
  openReminique:(value:{id:string;signal:AbortSignal})=>void;
  openWorkflow?:(value:{name:string;workflow:unknown;format:string;source:{type:string;id:string}})=>unknown;
  openVoice?:(value:object)=>unknown;
  openMusic?:(value:object)=>unknown;
  openEdit?:(value:Target)=>unknown;
  openMotion?:(value:Target&{mediaType:'video';asset:Track})=>unknown;
  sendVideo?:(value:Target&{mediaType:'video'})=>unknown;
  openSettings?:(value:Target&Omit<NonNullable<TrackInfo['videoGeneration']>,'kind'>)=>unknown;
  openModel?:(id:string)=>unknown;
  openPrompt?:(value:{positive:string;negative:string;source:string;sourceReference:{type:'gallery';id:string}})=>unknown;
  previewUrl:(url:unknown)=>string;
}

export abstract class MediaLibrary extends LitElement{
  context!:MediaContext;
  protected abstract media:Medium;
  protected abstract selected():string|undefined;
  protected abstract present(items:Track[],keep?:string):void;
  protected abstract occupied():boolean;
  protected abstract openById(id:string):void;
  protected abstract dismiss(quiet?:boolean):void;
  protected readonly life=new AbortController();
  protected readonly signal=this.life.signal;
  protected readonly updateView=()=>this.requestUpdate();
  protected folders!:Folders;
  protected filters!:Filters;
  protected picking=false;
  protected chosen=new Set<string>();
  protected shown:Track[]=[];
  protected query='';
  protected count=0;
  protected searchCount='';
  protected error='';
  protected loading=true;
  protected morePages=false;
  protected records?:Records;
  protected readonly files=new FileActions(this.signal,this.updateView,()=>this.applied(),message=>this.context.toast?.(message));
  protected all:Track[]=[];
  private listing?:AbortController;
  private searching?:AbortController;
  private searchTimer=0;
  private anchor=-1;
  private menu='';
  private busy=false;
  private shelves?:Collection[];
  private applied(){
    if(this.signal.aborted)return;
    this.dismiss();this.select(false);void this.reload();
  }
  protected get covered(){return this.filters.shown||this.folders.shown;}
  protected fail=(e:unknown)=>{if(!this.signal.aborted)this.context.toast?.((e as Error).message,{kind:'error'});};
  protected headerTitle(name:string,cls:string){
    return libraryTitle(name,L('무엇을 볼지 고르기','Choose what to show'),()=>this.layer(true),this.loading||this.error?'':this.count.toLocaleString(),cls,this.filters.label);
  }
  protected layer(filter:boolean){
    this.dismiss();if(this.media==='video')this.select(false);
    if(filter)this.filters.open();else this.folders.toggle();
  }
  protected fileWindows(){
    return html`${this.files.view()}${this.records?.view()}`;
  }
  connectedCallback(){
    super.connectedCallback();
    this.folders=new Folders(this.context,this.signal,this.updateView,()=>void this.reload(),this.media);
    this.filters=new Filters(this.media,this.signal,this.updateView,()=>{if(this.media==='video')this.select(false);void this.reload(true);});
  }
  protected start(keep?:string){
    const door=this.context.door;
    door.open=id=>this.openById(id);door.close=()=>this.dismiss(true);
    watchTracks(this.media,this.signal,()=>this.filters.current,()=>!!(this.occupied()||this.covered||this.loading||this.picking||this.query),()=>void this.reload());
    void this.reload(false,keep);
  }
  disconnectedCallback(){
    this.life.abort();this.listing?.abort();this.searching?.abort();clearTimeout(this.searchTimer);
    this.context.door.open=null;this.context.door.close=null;
    super.disconnectedCallback();
  }
  private async reload(reset=false,keep=reset?undefined:this.selected()){
    this.listing?.abort();this.searching?.abort();clearTimeout(this.searchTimer);
    const {signal}=this.listing=new AbortController();
    if(reset)this.loading=true;
    this.error='';this.requestUpdate();
    const accept=({items,total}:{items:Track[];total:number})=>{
      this.count=total;this.all=items;this.loading=false;
      if(!this.query||this.media==='audio')this.present(items,keep);
      const {door}=this.context;
      if(door.want){const id=door.want;door.want='';this.openById(id);}
      this.requestUpdate();
    };
    try{
      const result=await tracks(this.media,this.filters.current,signal,page=>{
        this.morePages=page.total>page.items.length;accept(page);
      });
      if(signal.aborted)return;
      this.morePages=false;
      if(this.media==='audio'||result.items.length!==this.all.length){
        if(!reset||this.media==='video')keep=this.selected()||keep;
        accept(result);
      }
      if(this.query)this.find(this.query);
    }catch(e){if(!signal.aborted){this.error=(e as Error).message;this.morePages=false;this.loading=false;
      if(this.media==='audio')this.context.toast?.(L('소리를 불러오지 못했어요: ','The sounds could not be read: ')+this.error,{kind:'error'});}}
    this.requestUpdate();
  }
  protected find(value:string){
    const q=this.query=value.trim();
    this.searching?.abort();clearTimeout(this.searchTimer);this.searchCount='';
    if(!q){this.present(this.all,this.selected());return;}
    const {signal}=this.searching=new AbortController();
    this.searchTimer=window.setTimeout(async()=>{
      try{
        const {items,total}=await tracks(this.media,this.filters.current,signal,()=>{},q);
        if(signal.aborted)return;
        this.searchCount=L(total+'개',total+' found')+(total>items.length?L(' 중 '+items.length+'개 표시',', '+items.length+' shown'):'');
        this.present(items);
      }catch(e){if(!signal.aborted)this.fail(e);}
    },this.media==='audio'?260:280);
  }
  protected async direct(id:string){
    const row=this.shown.find(v=>v.id===id);
    return row||getTrack(id,this.signal);
  }
  protected async love(item:Track){
    try{const result=await changePicture(item.id,'favorite',{favorite:!item.favorite});item.favorite=!!result.favorite;this.requestUpdate();}
    catch(e){this.fail(e);}
  }
  protected noteBusy=false;
  protected async saveNotes(d:TrackInfo,form:HTMLFormElement,done:()=>void){
    if(this.noteBusy)return;
    const body=new FormData(form);
    const tags=[...new Set(String(body.get('tags')||'').split(/[,\n]/).map(x=>x.trim()).filter(Boolean))];
    if(tags.length>50||tags.some(x=>[...x].length>80))return this.fail(new Error(L('태그는 50개까지, 하나에 80자까지예요','Up to 50 tags of 80 characters each')));
    const notes=String(body.get('notes')||''),before=d.annotation?.tags||[];
    const newTags=tags.join('\n')!==before.join('\n'),newNotes=notes!==(d.annotation?.notes||'');
    if(!newTags&&!newNotes){done();this.requestUpdate();return;}
    this.noteBusy=true;this.requestUpdate();
    try{
      const saved=await changePicture(d.id,'annotation',{...(newTags?{tags:await listNow(d.id,'tags',before,tags)}:{}),...(newNotes?{notes}:{})});
      d.annotation={...d.annotation,...(saved.annotation||{tags,notes})};done();
      this.context.toast?.(L('저장했어요','Saved'),{kind:'success'});
    }catch(err){this.fail(err);}
    finally{this.noteBusy=false;this.requestUpdate();}
  }

  /** Words being written are kept when their window closes, as on Images; only Cancel and Esc drop them. */
  protected keepNotes(d?:TrackInfo){
    const form=d&&this.renderRoot.querySelector<HTMLFormElement>('[data-lr-note-form],[data-ld-note]');
    if(form)void this.saveNotes(d,form,()=>{});
  }

  protected async toggleCollection(d:TrackInfo,id:string){
    const before=(d.collections||[]).map(c=>typeof c==='string'?c:c.id);
    const ids=await listNow(d.id,'collections',before,before.includes(id)?before.filter(c=>c!==id):[...before,id]);
    await changePicture(d.id,'collections',{ids});d.collections=ids;
  }
  protected fileAction(action:string,list:Track[]){
    if(action==='record'){
      if(!list.length||list.some(v=>v.availability!=='missing'))return;
      this.records=new Records(list,this.signal,this.updateView,(ids,closed)=>{
        if(closed)this.records=undefined;
        if(ids.size)this.applied();this.requestUpdate();
      });this.requestUpdate();
    }else this.files.open(action==='move',list.map(v=>({kind:'image',assetId:v.id,name:v.name||v.file,file:v.file,path:v.path,thumbnailUrl:v.thumbnailUrl})));
  }
  protected select(on:boolean){
    this.picking=on;
    if(!on){this.chosen.clear();this.anchor=-1;this.menu='';}
    this.requestUpdate();
  }
  protected mark(items:Track[],on:boolean){
    for(const v of items){
      if(!on)this.chosen.delete(v.id);
      else if(!this.chosen.has(v.id)&&this.chosen.size>=500){this.context.toast?.(L('한 번에 500개까지 고를 수 있어요','Up to 500 can be chosen at once'));break;}
      else this.chosen.add(v.id);
    }
    this.requestUpdate();
  }
  protected choose(n:number,range:boolean){
    const v=this.shown[n];if(!v)return;
    if(range&&this.anchor>=0)this.mark(this.shown.slice(Math.min(n,this.anchor),Math.max(n,this.anchor)+1),true);
    else this.mark([v],!this.chosen.has(v.id));
    this.anchor=n;
  }
  protected escapeLayer(){
    if(this.filters.shown)this.filters.escape();
    else if(this.folders.shown)this.folders.close();
    else if(this.menu&&this.media==='video'){this.menu='';this.requestUpdate();}
    else if(this.picking)this.select(false);
    else return false;
    return true;
  }
  private pickedTracks(){
    return (this.media==='audio'?this.all:this.shown).filter(v=>this.chosen.has(v.id));
  }
  private async batchAction(key:string,id=''){
    if(this.busy)return;
    const list=this.pickedTracks(),ids=list.map(v=>v.id);
    if(key==='clear'){this.select(false);this.select(true);return;}
    if(!ids.length)return;
    if(['move','delete','record'].includes(key))return this.fileAction(key,list);
    try{
      if(key==='add'||key==='take'){
        this.menu=this.menu===key?'':key;this.shelves=undefined;this.requestUpdate();
        if(this.menu)this.shelves=await collections(this.media,this.signal);
        return;
      }
      this.busy=true;this.requestUpdate();
      if(key==='collection'){
        await batch({ids,action:'collection',collectionId:id,mode:this.menu==='take'?'remove':'add'});
        if(this.media==='audio')this.context.toast?.(this.menu==='take'?L(ids.length+'개를 컬렉션에서 뺐어요',ids.length+' taken out of the collection'):L(ids.length+'개를 컬렉션에 넣었어요',ids.length+' added to the collection'),{kind:'success'});
        this.menu='';
      }else{
        const favorite=key==='love';await batch({ids,action:'favorite',favorite});
        for(const v of list)v.favorite=favorite;
        if(this.media==='audio')this.context.toast?.(favorite?L(ids.length+'개를 즐겨찾기에 넣었어요',ids.length+' added to favourites'):L(ids.length+'개를 즐겨찾기에서 뺐어요',ids.length+' removed from favourites'),{kind:'success'});
      }
    }catch(e){this.fail(e);}
    finally{this.busy=false;this.requestUpdate();}
  }
  protected selection(){
    if(!this.picking)return nothing;
    const video=this.media==='video',n=this.chosen.size,list=this.pickedTracks();
    const missing=list.filter(v=>v.availability==='missing').length;
    const b=(key:string,label:string,off=false,cls='')=>html`<button type="button" data-lr-act=${video?'sel-'+key:nothing} data-ld=${video?nothing:'sel-'+key} class=${cls||(this.menu===key?video?'is-now':'is-on':'')} ?disabled=${off||this.busy}
      @click=${()=>this.batchAction(key)}>${label}</button>`;
    const line=html`<b>${n?L(n.toLocaleString()+'개 고름',n.toLocaleString()+' chosen'):
      video?L('영상을 눌러 고르세요 · Shift를 누른 채 누르면 사이의 것까지','Click videos to choose · Shift-click takes everything between'):
      L('막대를 눌러 고르세요 · Shift를 누른 채 누르면 사이의 것까지','Click bars to choose · Shift-click takes everything between')}</b>
      ${n?html`${b('love',L('즐겨찾기','Favourite'))}${b('unlove',L('즐겨찾기 풀기','Unfavourite'))}
      ${b('add',L('컬렉션에 넣기','Add to collection'))}${b('take',L('컬렉션에서 빼기','Take out of collection'))}
      ${b('move',L('옮기기','Move'),!!missing)}${video&&missing===n?b('record',L('남은 기록 지우기','Remove records'),false,'is-risky'):b('delete',L('지우기','Delete'),video&&!!missing,'is-risky')}
      ${b('clear',L('고르기 풀기','Clear'))}`:nothing}`;
    return html`${this.menu?html`<div class=${video?'lr-sel-menu':'ld-sel-menu'}><h4>${this.menu==='add'?L('어느 컬렉션에 넣을까요','Add to which collection'):L('어느 컬렉션에서 뺄까요','Take out of which collection')}</h4>
      ${this.shelves?.length?this.shelves.map(c=>html`<button @click=${()=>this.batchAction('collection',c.id)}>${c.name}</button>`):
        html`<p>${this.shelves?L('아직 컬렉션이 없어요. 왼쪽 위 글자를 눌러 만들 수 있어요.','No collections yet. Make one from the title at the top left.'):L('읽는 중…','Reading…')}</p>`}</div>`:nothing}
      ${video?html`<div class="lr-sel-line">${line}</div>`:html`${line}<button @click=${()=>this.select(false)}>${L('끝내기','Done')}</button>`}`;
  }
}
