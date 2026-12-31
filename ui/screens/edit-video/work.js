import {html} from 'lit';
import {bindCreationWork,linkedWork,consumeWorkLink,updateLinkedWork} from '../../../shared/active-creation.js';
import {workGestures} from '../../data/creation-context.ts';
import {EditVideos} from '../../data/edit-video.js';
import {EditImages} from '../../data/edit-image.js';
import {environmentForNewWork} from '../../../shared/composer-execution-environment.js';
import {createVideoEditHistory,videoEditFingerprint as fingerprint,videoEditIdentifier as valid,
 videoEditMediaUrl as mediaUrl,videoEditOutputSize} from '../../../shared/edit-video-state.js';
import {captionsAtSize} from '../../../shared/caption-looks.js';
import {videoEditUpscaleWithDefaults as upscale} from '../../../shared/edit-video-upscale.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {VideoOutput} from './output.js';

const storageKey='awiw.edit.video.v1',label=key=>t('editVideo.'+key);
const row=w=>({id:w.id,title:w.name,updatedAt:w.updatedAt,summary:w.source?.name||''});
const copy=structuredClone;
// A save can outlive its screen. A remount using the same store must read the assigned id first.
const closingSaves=new WeakMap();
// Keep only the last mounted editor in this tab. Never write undo snapshots to persistent storage.
const lastEditor=new WeakMap();
export class VideoWork {
  /** @type {{id:string,status:string,mode:string,progress?:number,step?:{part:string,index:number,windows:number,since:string},saved?:{assetId:string}} | null} */
  job=null;
  history=createVideoEditHistory();
  output=new VideoOutput(this);
  scope=new AbortController();
  listing=false;inTrash=false;listError='';crop=false;trashed=[];works=[];recent=[];stamps=[];peaks=[];previewStart=0;previewDuration=4;
  panel='source';color='brightness';error='';maker={};loading=true;
  constructor(view,ctx){
    this.view=view;this.ctx=ctx;
    const signal=this.scope.signal;
    this.api=new EditVideos(ctx,signal,status=>{
      if(!this.work||status.environmentId!==(this.draft.upscale.environmentId||this.environment))return;
      this.upscaleLoading=status.loading;this.upscaleError=status.error;
      this.upscaleCatalog=status.catalog;this.upscaleEnvironmentId=status.environmentId;
      if(status.catalog&&this.draft.upscale.enabled){
        const selection=upscale(this.draft.upscale,status.catalog);
        if(fingerprint(selection)!==fingerprint(this.draft.upscale))this.set('upscale',selection,'catalog');
      }
      this.paint();
    });
    this.images=new EditImages(ctx.fetcher,signal);
    this.gestures=workGestures(ctx,()=>this.work);
    this.gestures.connect(view.shadowRoot,()=>!this.closed,()=>this.work&&!this.conflict?{work:this.work.transient?'new':this.work.id}:null);
    bindCreationWork(document,'edit',signal,()=>this.work?.transient?'':this.work?.id,view.shadowRoot);
  }
  get closed(){return this.scope.signal.aborted}
  owns(token){return !this.closed&&this.owner===token}
  paint=()=>{if(!this.closed)this.view.requestUpdate()};
  fail=error=>{if(!this.closed&&error.name!=='AbortError'){this.error=error.message||label('error');this.paint()}return false};
  async run(action){
    const owner=this.owner;
    try{return await action()}catch(e){if(this.owns(owner))this.fail(e);return false}
  }
  async start(restore){
    this.error='';this.loading=true;this.paint();
    try{
      await closingSaves.get(this.ctx.storage);
      if(this.closed)return;
      this.restoreStorage();
      this.capabilities=await this.api.request('/capabilities');
      this.works=await this.api.list(false);
      if(this.closed)return;
      this.loading=false;this.blank();
      const hash=location.hash,params=new URLSearchParams(hash.split('?')[1]);
      const work=params.get('work'),asset=params.get('asset'),linked=linkedWork(window);
      const resume=linked?this.works.find(row=>row.id===linked)?.id:restore&&this.opened.at(-1);
      const ok=valid(work)?await this.action('choose',work):valid(asset)?await this.import(asset):
        resume?await this.action('choose',resume):false;
      if(ok&&!this.closed&&(work||asset)&&location.hash===hash)consumeWorkLink(window,['work','asset'],valid(work)?work:'');
      if(!this.closed&&!this.work.sourceId)this.loadRecent();
    }catch(e){this.loading=false;this.fail(e)}
  }
  async loadRecent(){
    if(this.recentAsked)return;
    this.recentAsked=true;
    try{this.recent=await this.api.recent();this.paint()}catch{this.recentAsked=false}
  }
  restoreStorage(){
    let state;
    try{state=JSON.parse(this.ctx.storage?.getItem(storageKey))}catch{}
    this.opened=Array.isArray(state?.opened)?state.opened.filter(valid).slice(-16):[];
    this.jobs=Object.assign(Object.create(null),state?.jobs);
    this.drafts=Object.assign(Object.create(null),state?.drafts);
    this.folder=typeof state?.folder==='string'?state.folder:'';
  }
  store(){
    const w=this.work;
    if(!w||!this.opened)return;
    if(this.dirty)this.drafts[w.id]={revision:w.revision,name:w.name,settings:copy(this.draft),
      ...(w.transient?{transient:true,sourceId:w.sourceId,source:w.source}:{})};
    else if(!this.recovery)delete this.drafts[w.id];
    this.opened=this.opened.filter(id=>id!==w.id);
    if(!w.transient||this.dirty)this.opened=[...this.opened,w.id].slice(-16);
    try{this.ctx.storage?.setItem(storageKey,JSON.stringify({folder:this.folder,opened:this.opened,
      drafts:this.drafts,jobs:this.jobs}))}catch{this.error=tr('기기 초안을 저장하지 못했어요.','Local draft could not be saved.')}
  }
  blank(source=null){
    this.install({id:'evd_'+crypto.randomUUID(),name:source?.name?.replace(/\.[^.]+$/,'')||label('newWork'),
      revision:0,sourceId:source?.id||null,source,transient:true,settings:this.capabilities.defaults});
  }
  install(work,discard=false){
    if(!valid(work?.id)||!work.settings||work.sourceId&&(work.source?.id!==work.sourceId||!mediaUrl(work.source.url)))throw Error(label('sourceMissing'));
    this.owner?.abort();this.owner=new AbortController();
    this.playerKey=Symbol();
    this.output.reset();clearTimeout(this.timer);
    this.api.upscaler.invalidate();
    const local=discard?null:this.drafts[work.id];
    this.recovery=local?.settings&&local.revision!==work.revision?local:null;
    if(!work.transient)this.works=this.works.map(item=>item.id===work.id?work:item);
    updateLinkedWork(window,this.work?.id,work.transient?'':work.id);
    this.work=work;this.job=null;this.environment='';this.draft=copy(!this.recovery&&local?.settings||work.settings);
    this.draft.upscale=upscale(this.draft.upscale);
    this.dirty=Boolean(work.transient&&local)||fingerprint(this.draft)!==fingerprint(work.settings);
    Object.assign(this,{error:'',conflict:false,selected:-1,panel:'source',color:'brightness',crop:false,more:false,
      upscaleCatalog:null,upscaleLoading:false,upscaleError:'',upscaleEnvironmentId:'',peaks:[],previewStart:0,maker:{}});
    const prior=lastEditor.get(this.ctx.storage);
    this.history=createVideoEditHistory();
    this.history.reset(this.draft);
    if(prior&&work.id===prior.id){
      lastEditor.delete(this.ctx.storage);
      if(!discard&&!this.recovery&&work.sourceId===prior.sourceId&&work.revision===prior.revision&&fingerprint(this.draft)===prior.stamp){
        this.history=prior.history;this.panel=prior.panel;this.color=prior.color;
      }
    }
    this.store();
    const owner=this.owner;
    if(work.source?.hasAudio)this.api.waveform(work.source,owner.signal).then(peaks=>{
      if(this.owns(owner)){this.peaks=peaks;this.paint()}
    }).catch(()=>{});
    if(this.panel==='upscale'||this.draft.upscale.enabled)void this.catalog();
    if(this.panel==='text'||this.draft.watermark?.signature)void this.run(()=>this.signatures());
    this.output.resume();this.paint();
  }
  /** RTX VSR needs parts of its own in ComfyUI. First what is there, then (prepare) the person has said yes to the download. */
  async rtxSetup(prepare=false){
    const environmentId=this.draft.upscale.environmentId||this.environment,now=()=>!this.closed&&this.rtx?.environmentId===environmentId;
    clearTimeout(this.rtxTimer);
    this.rtx={...(this.rtx?.environmentId===environmentId?this.rtx:{environmentId}),reading:true};this.paint();
    try{
      const info=await this.api.rtxSetup(environmentId,prepare);
      if(!now())return;
      this.rtx={environmentId,info};
      if(info.status==='running')this.rtxTimer=setTimeout(()=>void this.run(()=>this.rtxSetup()),1800);
      else if(info.installed)void this.catalog();
    }finally{if(now()&&this.rtx.reading)this.rtx=null;this.paint()}
  }
  async catalog(){
    const owner=this.owner;
    try{
      const items=await (this.envPromise??=this.images.environments());
      if(!this.owns(owner))return;
      this.upscaleEnvironments=items.filter(e=>valid(e.id));
      const u=this.draft.upscale;
      const id=u.environmentId||environmentForNewWork(items)?.id;
      if(!valid(id))return;
      if(u.enabled&&!u.environmentId)this.set('upscale',{...u,environmentId:id},'environment');
      this.environment=id;
      if(!u.enabled&&!u.environmentId)this.upscaleEnvironmentId=id;
      await this.api.upscaler.load(id);
    }catch(e){this.envPromise=null;if(this.owns(owner))this.fail(e)}
  }
  async signatures(){this.stamps=(await this.images.signature()).items||[];this.paint()}
  blocked(){return !!(this.loading||this.importing||this.admitting||this.mutating)}
  get locked(){return this.blocked()||this.conflict||this.recovery||this.view.sound.recording}
  set(key,value,group=key){this.put({[key]:value},group)}
  /** Several settings that belong to one act (one step back). */
  put(values,group){
    if(this.locked)return;
    const {source}=this.work,size=()=>videoEditOutputSize(source,this.draft),was=size();
    Object.assign(this.draft,values);
    if(values.canvas||values.crop)this.draft.subtitles=captionsAtSize(this.draft.subtitles,was,size());
    this.changed(group);
  }
  patch(key,field,value){this.set(key,{...this.draft[key],[field]:value},key+'.'+field)}
  changed(key){
    if(key)this.history.capture(this.draft,{key});
    this.compare='edit';this.error='';
    this.dirty=fingerprint(this.draft)!==fingerprint(this.work.settings)||!!this.pending;
    this.store();this.paint();clearTimeout(this.timer);
    if(this.dirty)this.timer=setTimeout(()=>void this.flush(),700);
  }
  undo(command){
    if(this.locked)return;
    const value=this.history[command](this.draft);
    if(value){
      const prev=this.draft.upscale;this.draft=value;this.selected=-1;this.changed();
      if(value.upscale.enabled&&prev.environmentId!==value.upscale.environmentId)void this.catalog();
    }
  }
  async flush(force=false){
    clearTimeout(this.timer);
    if(this.conflict||this.recovery||this.closed)return false;
    if(this.pending)return await this.pending&&this.flush(force);
    if(!this.dirty&&!(force&&this.work.transient))return true;
    const old=this.work,settings=copy(this.draft);
    this.pending=this.api.save(old,settings).then(({work})=>{
      if(!valid(work?.id)||!old.transient&&work.id!==old.id)throw Error(label('savingFailed'));
      delete this.drafts[old.id];this.opened=this.opened.filter(id=>id!==old.id);
      this.work=work;this.works=[work,...this.works.filter(r=>r.id!==work.id)];
      this.dirty=fingerprint(settings)!==fingerprint(this.draft);
      if(!this.dirty)this.draft={...copy(work.settings),upscale:upscale(work.settings.upscale)};
      this.error='';this.store();return true;
    }).catch(e=>{this.conflict=e.status===409;this.store();return this.fail(e)})
      .finally(()=>{this.pending=null;this.paint()});
    this.paint();
    return await this.pending&&(!this.dirty||this.flush());
  }
  async import(input){
    if(this.locked||typeof input==='string'&&!valid(input))return false;

    this.importing=new AbortController();
    const signal=this.importing.signal;
    this.progress=0;this.paint();
    try{
      if(!await this.flush())return false;
      const {source}=typeof input==='string'?await this.api.request('/sources',{assetId:input},{signal}):
        await this.api.upload(input,this.capabilities.limits||{},signal,p=>{this.progress=p;this.paint()});
      if(signal.aborted||this.closed)return false;
      if(!valid(source?.id)||!mediaUrl(source.url))throw Error(label('sourceMissing'));
      if(!this.work.transient&&!this.work.sourceId){
        const {work}=await this.api.update(this.work,{sourceId:source.id});
        if(this.closed)return false;
        this.install(work);
      }else this.blank(source);
      return true;
    }catch(e){return this.fail(e)}
    finally{this.importing=null;this.paint()}
  }
  /** Brings a sound in for this work: a library sound by its id, or a file. */
  async importSound(input){
    if(this.locked)return;
    const {signal}=this.importing=new AbortController(),owner=this.owner;
    this.progress=0;this.paint();
    try{
      const {source}=input.assetId?await this.api.request('/sounds',input,{signal}):
        await this.api.upload(input,this.capabilities.limits||{},signal,p=>{this.progress=p;this.paint()},'audio');
      if(signal.aborted||!this.owns(owner))return;
      if(!valid(source?.id)||!mediaUrl(source.url))throw Error(label('error'));
      return source;
    }catch(e){if(this.owns(owner))this.fail(e)}
    finally{this.importing=null;this.paint()}
  }
  current(){return row(this.work)}
  getActiveId(){return this.work.id}
  list(q){return (this.inTrash?this.trashed:this.works).filter(w=>w.name.toLowerCase().includes(q.trim().toLowerCase())).map(row)}
  isMade({id}){return id!==this.work.id||!!this.work.sourceId}
  bringBack(id){return this.action('restore',id)}
  /** A video shows its first scene in the list.
      @returns {import('../../data/composer-works.ts').Known|undefined} */
  known(id){
    const source=[this.work,...this.works,...this.trashed].find(w=>w?.id===id)?.source;
    return source?.url?{count:1,faces:[{id:source.id,media:'video',url:source.url,thumb:source.posterUrl}]}:undefined;
  }
  get hideTools(){return !this.work.sourceId}
  getSaveStatus(){return {phase:'',message:'',canRetry:false}}
  tools(){
    return html`<button ?disabled=${this.locked} @click=${e=>{e.currentTarget.closest('[popover]').hidePopover();this.view.pick()}}>${label('replaceSource')}</button>`;
  }
  get trash(){
    return {
      open:this.inTrash,error:this.listError,label:label(this.inTrash?'activeWorks':'trash'),
      toggle:()=>this.readList(!this.inTrash),
      actions:id=>['restore','purge'].map(op=>html`<button ?disabled=${this.blocked()}
        @click=${()=>this.action(op,id).catch(this.fail)}>${label(op==='restore'?'restore':'deletePermanently')}</button>`)
    };
  }
  async readList(trash){
    this.listRead?.abort();
    const {signal}=this.listRead=new AbortController();
    this.listing=true;this.listError='';this.paint();
    try{
      const rows=await this.api.list(trash,signal);
      if(signal.aborted||this.closed)return false;
      if(trash)this.trashed=rows;
      else this.works=rows;
      this.inTrash=trash;
      return true;
    }catch(e){
      if(!signal.aborted)this.listError=e.message||label('error');
      return false;
    }finally{if(!signal.aborted){this.listing=false;this.paint()}}
  }
  async rename(name,id=this.work.id){
    name=name.trim();
    if(!name||this.locked)return false;
    this.mutating=true;
    try{
      if(id!==this.work.id){
        const {work}=await this.api.update(this.works.find(w=>w.id===id),{name});
        this.works=this.works.map(item=>item.id===id?work:item);return true;
      }
      if(this.work.transient){this.work.name=name;this.dirty=true;this.store();return this.flush()}
      if(!await this.flush())return false;
      const {work}=await this.api.update(this.work,{name});
      if(this.closed)return false;
      this.work=work;this.works=this.works.map(item=>item.id===work.id?work:item);
      this.store();return true;
    }finally{this.mutating=false;this.paint()}
  }
  async action(command,id){
    if(this.blocked())return false;
    if(command==='open')return this.readList(false);
    this.listError='';
    this.mutating=true;this.paint();
    try{
      if(command!=='reload'&&!await this.flush())return false;
      if(this.closed)return false;
      if(command==='new'){this.blank();this.loadRecent();return true}
      if(!valid(id))return false;
      if(['delete','restore','purge'].includes(command)){
        const op=command==='delete'?'trash':command;
        const work=id===this.work.id?this.work:(op==='trash'?this.works:this.trashed).find(item=>item.id===id);
        if(!work)return false;
        if(op==='purge'&&!await this.view.ask(work.name+' — '+label('deleteWorkHelp'),label('deletePermanently'),true))return false;
        if(this.closed)return false;
        const {work:moved}=await this.api.request('/works/'+id+'/'+op,{expectedRevision:work.revision});
        if(this.closed)return false;
        if(op!=='restore'){
          this.opened=this.opened.filter(key=>key!==id);delete this.drafts[id];delete this.jobs[id];
          if(id===this.work.id){this.blank();this.loadRecent()}
        }
        this.store();
        this.trashed=this.trashed.filter(item=>item.id!==id);
        if(op==='trash'){this.works=this.works.filter(item=>item.id!==id);this.trashed.unshift(moved)}
        if(op==='restore')await this.readList(false);
        return true;
      }
      const local=this.drafts[id];
      const work=local?.transient?{...local,id}:(await this.api.request('/works/'+id)).work;
      if(this.closed)return false;
      if(work?.id!==id)throw Error(label('sourceMissing'));
      this.install(work,command==='reload');
      if(!work.sourceId)this.loadRecent();
      return true;
    }finally{this.mutating=false;this.paint()}
  }
  close(){
    const {storage}=this.ctx;
    const remember=()=>{
      if(!storage||!this.work?.sourceId||this.conflict||this.recovery)return;
      const {id,sourceId,revision}=this.work;
      lastEditor.set(storage,{id,sourceId,revision,stamp:fingerprint(this.draft),history:this.history,panel:this.panel,color:this.color});
    };
    if(this.pending&&storage){
      const pending=this.pending.then(remember);
      closingSaves.set(storage,pending);
      pending.finally(()=>{if(closingSaves.get(storage)===pending)closingSaves.delete(storage)});
    }else remember();
    clearTimeout(this.rtxTimer);this.listRead?.abort();this.store();this.scope.abort();this.owner?.abort();this.gestures.disconnect();
    this.importing?.abort();clearTimeout(this.timer);this.output.reset();
  }
}
