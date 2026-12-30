import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {imageWorkSupportsWorkspace} from '../../../shared/image-workspace-kind.js';
import {workGestures} from '../../data/creation-context.ts';
import {reportEngineError} from '../../../shared/comfy-engine.js';
import {EditImages,emptyEdit,restoreEdit,editSnapshot,duplicateEdit,authoredEdit,pictureChoice} from '../../data/edit-image.js';
import {enlargeWays,finishEnlarge} from '../../data/image-enlarge.ts';
import {FixTools} from '../../data/image-fix.ts';
import {Photo} from './photo.js';
import {koEn} from '../../../shared/i18n.js';

export class ImageWork{
  constructor(ctx,view){
    this.ctx=ctx;this.view=view;this.life=new AbortController();
    this.busy=false;this.loading=false;this.error='';this.notice='';
    this.recent=[];this.ways=[];this.enlarging='';this.luts=[];this.stamps=[];this.environments=[];
    this.work=emptyEdit();
    try{
      const saved=JSON.parse(ctx.storage?.getItem('awiw.composer.image.v1')||'null');
      if(saved&&imageWorkSupportsWorkspace(saved,'edit'))this.work=restoreEdit(saved);
    }catch{/* The server collection can still be opened. */}
    this.session=createCreationSession({
      kind:'image',storage:ctx.storage,controls:ctx.workControls,store:ctx.workStore,toast:ctx.toast,
      ...workGestures(ctx,()=>this.work),acceptsWork:w=>imageWorkSupportsWorkspace(w,'edit'),
      deferEmptyWork:true,saveSettingsOnlyDraft:false,hasLegacyWork:authoredEdit(this.work)||!!this.work.editor.basic.source,
      hasAuthoredContent:authoredEdit,createSnapshot:emptyEdit,getSnapshot:()=>editSnapshot(this.work,this.session?.current()?.snapshot),duplicateSnapshot:duplicateEdit,
      applySnapshot:w=>this.install(w),isBusy:()=>this.busy||this.loading,
      paint:()=>view.requestUpdate()
    });
  }
  get e(){return this.work.editor}
  get basic(){return this.e.basic}
  get env(){return this.api.environment(this.work,this.environments)}
  get character(){return this.work.characterEdit}
  get context(){return this.ctx.character?.characterEditOutputContext(this.character)}
  get enabled(){return !this.life.signal.aborted&&!this.session.blocked()}
  async start(){
    const api=new EditImages(this.ctx.fetcher,this.life.signal);
    const observe=(promise,key)=>promise.then(rows=>{if(!this.life.signal.aborted){this[key]=rows;this.view.requestUpdate()}}).catch(e=>this.report(e));
    this.initial=observe(api.environments(),'environments');
    void observe(api.luts(),'luts');void observe(api.recent(),'recent');
    await mountCreationScreen(this.session,this.view.shadowRoot,this.ctx.restoreCurrent,this.life.signal);
    this.ctx.watch?.(()=>void this.refresh(),this.life.signal);
  }
  async refresh(){
    const {api}=this;
    if(!api||api.signal.aborted)return;
    try{
      const envs=await api.environments();
      if(api.signal.aborted)return;
      this.environments=envs;
      if(this.basic.outputFormat==='hdr-avif')await this.checkHdr(true);
      this.view.requestUpdate();
    }catch(e){if(!api.signal.aborted)this.report(e)}
  }
  dispose(){
    this.batch=null;this.hdrStatus=null;this.scope?.abort();this.photo?.stop();this.photo=null;
  }
  close(){this.life.abort();this.dispose();this.session.unmount()}
  report(e){
    if(reportEngineError(this.env.environmentId,e))return;
    if(!this.life.signal.aborted&&e?.name!=='AbortError'){this.error=e?.message||String(e);this.view.requestUpdate()}
  }
  async install(raw){
    this.dispose();this.scope=new AbortController();const signal=this.scope.signal;
    this.api=new EditImages(this.ctx.fetcher,signal);
    this.work=restoreEdit(raw);
    this.loading=true;this.error='';this.notice='';this.view.reset();
    try{
      await this.fromAi(signal);
      if(this.basic.source){
        this.basic.source=await this.api.reopen(this.basic.source);
        await this.startPhoto();
      }
      if(this.basic.signature?.id)await this.signatures();
    }catch(e){if(!signal.aborted)this.report(e)}
    finally{if(!signal.aborted){this.loading=false;this.view.requestUpdate()}}
  }
  // Work left in the old AI editing opens with the picture it had reached. What was asked there stays in the record.
  async fromAi(signal){
    const e=this.e;
    if(e.mode!=='ai')return;
    const picture=e.ai.candidate||e.ai.source;
    if(picture&&picture.id!==e.basicAiSource){
      const basic=await this.api.original(this.context&&picture.characterOutputAvailable?{characterSource:{sourceId:picture.id,environmentId:picture.environmentId}}:await this.api.pixels(picture),this.context);
      if(signal.aborted)return;
      e.basic=basic;e.basicAiSource=picture.id;
    }
    e.mode='basic';
  }
  async startPhoto(){
    this.photo?.stop();this.view.requestUpdate();await this.view.updateComplete;
    if(this.scope.signal.aborted)return;
    this.photo=new Photo(this.view.shadowRoot.querySelector('.native'),this.basic,()=>this.touch(),()=>this.view.requestUpdate());
    await this.photo.start();
    if(this.view.tool==='crop')this.photo?.cropMode(true);
    if(this.basic.outputFormat==='hdr-avif'){await this.initial;void this.checkHdr()}
    this.view.requestUpdate();
  }
  async run(fn){
    if(!this.enabled)return false;
    const scope=this.scope;
    this.busy=true;this.error='';this.notice='';this.view.requestUpdate();
    try{return await fn()!==false&&!scope.signal.aborted}
    catch(e){if(!scope.signal.aborted)this.report(e);return false}
    finally{this.busy=false;this.view.requestUpdate()}
  }
  change(){this.session.capture({userEdit:true});this.view.requestUpdate()}
  touch(){
    const {lutId,signature,outputFormat,enlarge}=this.basic;
    // Put back by hand or by "Start over", there is nothing to save again.
    this.basic.dirty=!this.photo||this.photo.touched||!!(lutId||signature?.id||enlarge)||outputFormat!=='png';this.basic.savedResult=null;
    this.notice='';this.change();
  }
  async checkHdr(refresh=false){
    const api=this.api,id=this.env.environmentId;
    this.hdrStatus=null;this.view.requestUpdate();
    try{
      const status=await api.hdr(id,refresh);
      if(this.api===api&&this.env.environmentId===id)this.hdrStatus=status;
    }catch(e){if(this.api===api)this.hdrStatus={available:false,reason:e.message}}
    if(!api.signal.aborted)this.view.requestUpdate();
  }
  /** The ways of enlarging, read when the size is looked at. */
  async readWays(){
    const {api}=this,ways=await enlargeWays(api.signal,this.env.environmentId);
    if(this.api===api){this.ways=ways;this.view.requestUpdate()}
  }
  async signatures(){this.stamps=(await this.api.signature()).items||[];this.view.requestUpdate()}
  async incoming(input,current=()=>true){
    if(!this.enabled||!current())return false;
    const origin=this.session.getActiveId();
    const session=input.characterEdit&&this.ctx.character?.restoreCharacterEditSession(input.characterEdit);
    if(input.characterEdit&&(!session||session.canceled||session.appliedAssetId||input.assetId!==session.context.sourceAssetId))return false;
    if([input.assetId,input.sourceId,input.promptId,input.imageDataUrl,input.dataUrl].filter(Boolean).length!==1)return false;
    const work=emptyEdit(),e=work.editor;
    if(session)work.characterEdit=session;
    const ok=await this.run(async()=>{
      if(authoredEdit(this.work)){
        const savedCopy=!this.basic.dirty&&input.assetId&&input.assetId===this.basic.savedResult?.assetId&&!this.character;
        if(!savedCopy&&!await this.view.ask(koEn('지금 작업을 남겨 두고 다른 그림을 열까요?','Keep this work and open a different picture?'),koEn('열기','Open')))return false;
        if(!current()||!await this.session.flush())return false;
      }
      await this.initial;e.environment=this.api.environment(work,this.environments,input.environmentId||session?.context.environmentId);
      const context=session&&this.ctx.character.characterEditOutputContext(session);
      if(input.sourceId||input.promptId){
        const {environmentId:sourceEnvironmentId}=e.environment,made=await new FixTools(e.environment,this.ctx.fetcher,this.scope.signal)
          .source(input.sourceId?{sourceId:input.sourceId,sourceEnvironmentId}:{promptId:input.promptId,fileIndex:input.fileIndex});
        e.basic=await this.api.original({...await this.api.pixels(made),name:input.name||made.name},context);
      }else e.basic=await this.api.original(input,context);
    });
    if(!ok||!current()||origin!==this.session.getActiveId())return false;
    return this.session.createWork({snapshot:work,title:session?input.name||e.basic.source?.name:undefined,transient:!session});
  }
  stamp(batch,current=()=>true){
    return this.run(async()=>{
      const rows=batch.failed;
      this.batch=batch;batch.failed=[];
      for(const row of rows){
        if(!current()||this.scope.signal.aborted)return false;
        try{
          const result=await this.api.signature('/stamp',{assetId:pictureChoice(row).assetId,signature:batch.signature});
          if(!result.assetId)throw Error(koEn('저장 결과 없음','Missing saved copy'));
          batch.saved.push(result.assetId);
        }catch(e){
          if(e.name==='AbortError')throw e;
          batch.failed.push(row);
        }
        this.view.requestUpdate();
      }
      this.notice=koEn('저장 ','Saved ')+batch.saved.length+'/'+batch.total;
      if(batch.failed.length)this.error=koEn('실패 ','Failed ')+batch.failed.map(r=>r.name||r.assetId).join(', ');
    });
  }
  async choose(choice,purpose,current){
    if(purpose==='batch'){
      const signature=this.view.placement();
      if(!signature||!choice.assets?.length)return false;
      const rows=[...new Map(choice.assets.map(x=>[x.assetId,x])).values()];
      return this.stamp({signature,failed:rows,saved:[],total:rows.length},current);
    }
    const value=pictureChoice(choice);
    if(purpose==='logo'||purpose==='bright')return this.run(async()=>{
      const input=await this.api.logo(value);
      if(!current())return false;
      this.view.logo(purpose,input);
    });
    return this.incoming(value,current);
  }
  save(){return this.keep(begun=>this.api.render(this.basic,this.photo.capture(),this.env,true,this.view.placement(true),begun))}
  /** The screen was left while the picture was being made larger: it is waited for again. */
  resume(){
    const {enlarging:id}=this.basic;
    if(id&&!this.enlarging&&this.enabled&&this.photo)void this.run(()=>this.keep(begun=>{begun(id);return finishEnlarge({id,status:'working'},this.scope.signal)}));
  }
  /** Takes in the picture `make` comes to; an enlarging it begins is remembered with the work until then. */
  async keep(make){
    const {signal}=this.scope,b=this.basic,id=this.session.getActiveId(),ch=this.ctx.character;
    const binding=ch?.characterEditSaveBinding(this.character,id);
    const result=await make(job=>{this.enlarging=b.enlarging=job;this.change()}).finally(()=>{this.enlarging='';if(!signal.aborted&&b.enlarging){delete b.enlarging;this.change()}});
    if(!result){this.notice=koEn('멈췄어요 · 저장하지 않았어요','Stopped · nothing was saved');return}
    b.savedResult={assetId:result.assetId,width:result.width,height:result.height,sourceId:b.source.id,url:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/file'};
    b.dirty=false;
    if(binding){
      const next=ch.recordCharacterEditSaved(this.character,result,binding,this.session.getActiveId());
      if(next)this.work.characterEdit=next;
    }
    this.notice=koEn('새 그림으로 저장했어요','Saved as a new picture');
    this.change();await this.session.flush();
  }
  /** The picture as it stands, to be changed by words: the original itself when nothing was touched here. */
  async say(){
    const b=this.basic,{sourceAssetId,name}=b.source,{context}=this;
    const input=b.savedResult&&!b.dirty?{assetId:b.savedResult.assetId}:sourceAssetId&&!b.dirty?{assetId:sourceAssetId}
      :{imageDataUrl:(await this.api.render(b,this.photo.capture(),this.env,false,this.view.placement(true))).dataUrl};
    if(!await this.session.flush())return;
    this.ctx.openFix({...input,name,...(context?{characterEdit:this.character}:{})});
  }
  async returnCharacter(){
    const id=this.session.getActiveId();
    const applied=await this.ctx.character.applyCharacterEditSaved(this.character,{receiveEditedAsset:this.ctx.receiveEditedAsset,
      isCurrent:token=>this.enabledForReturn(id,token)});
    if(!this.enabledForReturn(id,applied.context.token))return;
    this.work.characterEdit=applied;this.change();await this.session.flush();
  }
  enabledForReturn(id,token){return !this.scope.signal.aborted&&this.session.getActiveId()===id&&this.character?.context.token===token}
}
