import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {imageWorkSupportsWorkspace} from '../../../shared/image-workspace-kind.js';
import {workGestures} from '../../data/creation-context.ts';
import {reportEngineError} from '../../../shared/comfy-engine.js';
import {EditImages,emptyEdit,restoreEdit,editSnapshot,duplicateEdit,authoredEdit,pictureChoice} from '../../data/edit-image.js';
import {AiEdit,engineInfo,analysis} from '../../data/edit-ai.js';
import {Photo} from './photo.js';
import {koEn} from '../../../shared/i18n.js';

export class ImageWork{
  constructor(ctx,view){
    this.ctx=ctx;this.view=view;this.life=new AbortController();
    this.busy=false;this.loading=false;this.error='';this.notice='';this.progress=null;
    this.recent=[];this.luts=[];this.stamps=[];this.environments=[];
    this.work=emptyEdit();this.guidance=analysis(ctx,()=>view.requestUpdate());
    try{
      const saved=JSON.parse(ctx.storage?.getItem('awiw.composer.image.v1')||'null');
      if(saved&&imageWorkSupportsWorkspace(saved,'edit'))this.work=restoreEdit(saved);
    }catch{/* The server collection can still be opened. */}
    this.session=createCreationSession({
      kind:'image',storage:ctx.storage,controls:ctx.workControls,store:ctx.workStore,toast:ctx.toast,
      ...workGestures(ctx,()=>this.work),acceptsWork:w=>imageWorkSupportsWorkspace(w,'edit'),
      deferEmptyWork:true,saveSettingsOnlyDraft:false,hasLegacyWork:authoredEdit(this.work)||!!this.work.editor.basic.source||!!this.work.editor.ai.source,
      hasAuthoredContent:authoredEdit,createSnapshot:emptyEdit,getSnapshot:()=>editSnapshot(this.work,this.session?.current()?.snapshot),duplicateSnapshot:duplicateEdit,
      applySnapshot:w=>this.install(w),isBusy:()=>this.busy||this.loading||this.running,
      onLastClose:()=>this.session.createWork(),paint:()=>view.requestUpdate()
    });
  }
  get e(){return this.work.editor}
  get basic(){return this.e.basic}
  get ai(){return this.e.ai}
  get catalog(){return this.models}
  set catalog(value){
    this.models=value;
    // Pointing needs the selection model. Without it, paint.
    if(value&&!value.selection?.available&&['include','exclude'].includes(this.ai.tool))this.ai.tool='paint';
  }
  get running(){return !!(this.ai.job||this.ai.guideJob)}
  get env(){return this.api.environment(this.work,this.environments)}
  get client(){return new AiEdit(this.api,this.env)}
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
    const api=this.api;
    if(!api||api.signal.aborted||this.refreshing===api)return;
    const ai=this.ai;
    this.refreshing=api;
    try{
      const envs=await api.environments();
      if(api.signal.aborted||ai!==this.ai)return;
      this.environments=envs;
      if(this.e.mode==='basic'){
        if(this.basic.outputFormat==='hdr-avif')await this.checkHdr(true);
      }else if(this.env.environmentId){
        const catalog=await this.editing(this.client);
        if(api.signal.aborted||ai!==this.ai||this.e.mode!=='ai')return;
        this.catalog=catalog;
        if(catalog&&this.unchosen===ai){this.settle(ai,catalog);this.change()}
        if(this.running)this.poll();
        else if(ai.source)await this.inspectAssist();
      }
    }catch(e){if(!api.signal.aborted&&ai===this.ai)this.report(e)}
    finally{
      if(this.refreshing===api)this.refreshing=null;
      if(!api.signal.aborted)this.view.requestUpdate();
    }
  }
  dispose(){
    this.guidance.deactivate();this.batch=null;this.progress=null;this.hdrStatus=null;this.assist=null;this.assistFor=null;clearTimeout(this.timer);this.scope?.abort();this.polling=false;this.photo?.stop();this.photo=null;
  }
  close(){this.life.abort();this.dispose();this.session.unmount()}
  report(e){
    if(reportEngineError(this.env.environmentId,e))return;
    if(!this.life.signal.aborted&&e?.name!=='AbortError'){this.error=e?.message||String(e);this.view.requestUpdate()}
  }
  async install(raw){
    this.dispose();this.scope=new AbortController();const signal=this.scope.signal;
    this.api=new EditImages(this.ctx.fetcher,signal);
    this.work=restoreEdit(raw);this.catalog=null;
    if(this.ai.preparedAccepted&&this.ai.prepared){
      this.ai.manualReplacementPrompt=this.ai.prepared.prepared.replacementPrompt;
      this.ai.manualScenePrompt=this.ai.prepared.prepared.scenePrompt;
      this.ai.preparedAccepted=false;
    }
    this.loading=true;this.error='';this.notice='';this.view.reset();
    try{
      if(this.basic.source&&this.e.mode==='basic'){
        this.basic.source=await this.api.reopen(this.basic.source);
        await this.startPhoto();
      }
      if(this.basic.signature?.id)await this.signatures();
      if(this.e.mode==='ai'){
        await this.initial;
        try{if(this.env.environmentId)this.catalog=await this.editing(this.client)}
        finally{if(!signal.aborted)await this.restoreAi()}
      }
    }catch(e){if(!signal.aborted)this.report(e)}
    finally{if(!signal.aborted){this.loading=false;this.view.requestUpdate();if(this.running)this.poll()}}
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
    catch(e){if(!scope.signal.aborted){if(e.uncertain){this.ai.uncertain=true;this.change()}this.report(e)}return false}
    finally{this.busy=false;this.view.requestUpdate()}
  }
  change(){this.session.capture({userEdit:true});this.view.requestUpdate()}
  touch(){
    this.view.preview='';this.view.review='edit';this.basic.dirty=true;this.basic.savedResult=null;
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
  async inspectAssist(){
    const ai=this.ai,client=this.client;
    this.assist=null;
    try{
      const status=await client.request('/prompt-assist/status');
      if(ai===this.ai)this.assist=status;
    }catch(e){if(ai===this.ai)this.assist={available:false,reason:e.message}}
    if(!client.api.signal.aborted)this.view.requestUpdate();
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
        const savedCopy=this.e.mode==='basic'&&!this.basic.dirty&&input.assetId&&input.assetId===this.basic.savedResult?.assetId&&!this.character;
        if(!savedCopy&&!await this.view.ask(koEn('지금 작업을 남겨 두고 다른 그림을 열까요?','Keep this work and open a different picture?'),koEn('열기','Open')))return false;
        if(!current()||!await this.session.flush())return false;
      }
      await this.initial;e.environment=this.api.environment(work,this.environments,input.environmentId||session?.context.environmentId);
      if(input.sourceId||input.promptId){
        if(input.promptId&&(!Number.isSafeInteger(input.fileIndex)||input.fileIndex<0))throw Error('Invalid file');
        const ai=new AiEdit(this.api,e.environment);
        e.ai=await ai.open(input.sourceId?{sourceId:input.sourceId}:{promptId:input.promptId,fileIndex:input.fileIndex});
        await this.recommend(e.ai,ai);
        e.mode='ai';
      }else{
        if(!input.assetId&&!input.imageDataUrl&&!input.dataUrl)throw Error(koEn('그림이 필요해요.','Choose an image.'));
        e.basic=await this.api.original(input,session&&this.ctx.character.characterEditOutputContext(session));
      }
    });
    if(!ok||!current()||origin!==this.session.getActiveId())return false;
    return this.session.createWork({snapshot:work,title:session?input.name||e.basic.source?.name||e.ai.source?.name:undefined,transient:!session});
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
    if(purpose==='reference'||purpose==='guide')return this.run(async()=>{
      const {source}=await this.client.open(value);
      if(!current())return;
      if(purpose==='reference'){
        if(this.ai.engine==='native-inpaint'){
          this.chooseEngine('reference-edit',source);
          this.notice=koEn('참조 이미지를 쓸 수 있게 편집 방식을 Qwen 참조 편집으로 바꿨어요.','Switched to Qwen reference editing so the reference image can be used.');
        }else this.modify({reference:source});
      }
      else await this.submit('guide',undefined,source.id);
    });
    if(this.e.mode==='ai'&&!this.ai.source&&!this.basic.source&&!this.character){
      return this.run(async()=>{
        await this.initial;
        const a=await this.client.open(value);
        if(!current())return false;
        await this.admitAi(a);
      });
    }
    return this.incoming(value,current);
  }
  async restoreAi(){
    if(this.ai.source&&this.env.environmentId&&this.assistFor!==this.ai){
      this.assistFor=this.ai;void this.inspectAssist();
    }
    await this.view.restoreMask();
  }
  async recommend(a,client){
    const catalog=await this.editing(client);
    if(catalog)this.settle(a,catalog);else this.unchosen=a;
    return catalog;
  }
  /** What this ComfyUI can edit with; null while it is off (comfy-off.ts says so and switches it on). */
  async editing(client,id=this.env.environmentId){
    try{return await client.request('/catalog')}
    catch(e){if(reportEngineError(id,e))return null;throw e}
  }
  // A picture brought in while ComfyUI was off gets its engine from the first catalogue that comes.
  settle(a,catalog){
    if(this.unchosen===a)this.unchosen=null;
    const preferred=catalog.editing?.preferredEngine;
    a.engine=[preferred,'reference-edit','native-inpaint','flux3-reference-edit','moss-reference-edit'].find(engine=>engine&&engineInfo(catalog,{engine})?.available)||a.engine;
    a.generationMode=a.engine==='moss-reference-edit'?'whole-image':'masked';
    a.steps=null;
  }
  async admitAi(a){
    const catalog=await this.recommend(a,this.client);
    this.e.ai=a;this.catalog=catalog;this.e.mode='ai';this.view.preview='';this.view.region=null;
    await this.restoreAi();this.change();
  }
  async switchMode(mode){
    const e=this.e,b=this.basic;
    if(e.mode===mode)return;
    await this.initial;
    if(mode==='ai'){
      const key=JSON.stringify(b);
      if(b.source&&key!==e.aiBasicKey){
        const image=this.photo.capture();
        const result=b.lutId&&b.lutStrength?await this.api.render(b,image,this.env,false):image;
        const a=await this.client.open({imageDataUrl:result.dataUrl,name:b.source.name});
        await this.admitAi(a);e.aiBasicKey=JSON.stringify(b);e.basicAiSource=a.source.id;
      }else{
        if(this.env.environmentId)this.catalog=await this.editing(this.client);
        e.mode=mode;await this.restoreAi();
      }
      this.photo?.stop();this.photo=null;
    }else{
      const a=this.ai.source;
      if(a&&a.id!==e.basicAiSource){
        const input=this.context&&a.characterOutputAvailable?{characterSource:{sourceId:a.id,environmentId:a.environmentId}}:await this.api.pixels(a);
        const basic=await this.api.original(input,this.context);
        e.basic=basic;e.basicAiSource=a.id;e.aiBasicKey=JSON.stringify(basic);
      }
      this.guidance.deactivate();e.mode=mode;
      try{if(this.basic.source)await this.startPhoto()}
      catch(error){e.mode='ai';this.photo?.stop();this.photo=null;throw error}
    }
    this.view.review='edit';this.view.preview='';this.change();
  }
  chooseEngine(engine,reference=this.ai.reference){
    this.modify({engine,...(engine==='moss-reference-edit'?{operation:'modify'}:{}),guide:null,reference:engine==='native-inpaint'||engine==='moss-reference-edit'?null:reference,
      generationMode:engine==='moss-reference-edit'?'whole-image':'masked',steps:null,guideEnabled:false,mossSettings:null,mossSettingsInvalid:false});
  }
  modify(values){
    if(['replacementPrompt','scenePrompt','generationPrompt','operation','engine','generationMode','source'].some(key=>key in values)){
      this.ai.manualReplacementPrompt='';this.ai.manualScenePrompt='';
    }
    if(values.candidate===null)this.ai.candidateDraft=null;
    Object.assign(this.ai,values,{prepared:null,preparedAccepted:false});
    this.view.region=null;this.change();
  }
  async selectResult(row){
    if(row.sourceId!==this.ai.source?.id)return;
    const a=this.ai;
    const draft=row.draft;
    if(draft){
      if(draft.source?.id!==a.source.id||draft.environmentId!==this.env.environmentId)return;
      const {source,environmentId,executionBinding,comparisonResults,accepted}=a;
      Object.assign(a,draft,{source,environmentId,executionBinding,accepted,comparisonResults,candidate:row.result,
        candidateDraft:draft,compare:false,job:null,guideJob:null,uncertain:false});
      this.view.region=null;this.change();
    }else{
      this.modify({candidate:row.result,candidateDraft:null,engine:row.engine,compare:false,replacementPrompt:row.instruction,
        generationMode:row.engine==='moss-reference-edit'?'whole-image':'masked',mossSettings:row.mossSettings});
    }
    await this.restoreAi();
  }
  async environment(id){
    const next=this.api.environment(this.work,this.environments,id);
    if(!this.environments.some(x=>x.id===id)||id===this.env.environmentId)return;
    if(this.ai.candidate)throw Error(koEn('먼저 후보를 적용하거나 거절해 주세요.','Accept or reject the candidate first.'));
    const client=new AiEdit(this.api,next);
    const catalog=await this.editing(client,id),ai=await client.transfer(this.ai);
    this.e.ai=ai;this.e.environment=next;this.catalog=catalog;
    await this.restoreAi();this.change();
  }
  guided(on){
    const a=this.ai;
    this.modify(on?{maskedEngine:['reference-edit','native-inpaint'].includes(a.engine)?a.engine:'reference-edit',engine:'native-inpaint',generationMode:'guided',steps:null}
      :{engine:a.maskedEngine,generationMode:'masked',steps:null});
  }
  // The take stays among the results. Only the review closes.
  keepOriginal(){this.modify({candidate:null,compare:false})}
  retry(){this.keepOriginal();return this.submit('generate')}
  async submit(kind,points,guideSourceId){
    this.progress=null;
    await this.guidance.stopForGeneration();
    const update=await this.client.submit(this.ai,kind,this.catalog,this.context,points,guideSourceId);
    Object.assign(this.ai,update);this.change();
    if(this.running)this.poll();
  }
  poll(){
    if(this.polling||!this.running)return;
    clearTimeout(this.timer);this.view.checkAgain=false;this.error='';
    const scope=this.scope,a=this.ai;
    const check=async()=>{
      this.polling=true;
      try{
        const update=await this.client.poll(a);
        if(scope.signal.aborted||a!==this.ai)return;
        if(update.pending){this.progress=update.pending;this.view.requestUpdate();this.timer=setTimeout(check,this.ctx.pollMs||1500);return}
        this.progress=null;
        const {error,...patch}=update;
        Object.assign(a,patch);if(error)this.error=String(error);
        if(patch.maskDataUrl)await this.restoreAi();
        this.change();
      }catch(e){if(!scope.signal.aborted){this.report(e);this.view.checkAgain=true}}
      finally{if(!scope.signal.aborted)this.polling=false}
    };
    void check();
  }
  async reuse(row){
    if(!row.environmentId||row.environmentId===this.env.environmentId)return row;
    return (await this.client.open({sourceId:row.id,sourceEnvironmentId:row.environmentId})).source;
  }
  async previous(){
    const source=await this.reuse(this.ai.accepted.at(-1));
    this.modify({source,accepted:this.ai.accepted.slice(0,-1),candidate:null,maskId:'',maskDataUrl:'',hasMask:false,points:[],guide:null,comparisonResults:[],sourceDigest:''});
    await this.restoreAi();
  }
  async accept(){
    const a=this.ai;
    if(!a.candidate)return;
    const next=await this.reuse(a.candidate);
    a.accepted=[...a.accepted,a.source].slice(-20);a.source=next;
    this.modify({candidate:null,compare:false,maskId:'',hasMask:false,points:[],maskDataUrl:'',guide:null,comparisonResults:[],sourceDigest:''});
    return this.view.restoreMask();
  }
  async output(save){
    if(this.e.mode==='ai'){await this.accept();await this.switchMode('basic')}
    const b=this.basic,id=this.session.getActiveId(),ch=this.ctx.character;
    const binding=ch?.characterEditSaveBinding(this.character,id);
    const result=await this.api.render(b,this.photo.capture(),this.env,save,this.view.placement(true));
    if(!save){this.view.preview=result.dataUrl;this.view.review='preview';return}
    b.savedResult={assetId:result.assetId,width:result.width,height:result.height,sourceId:b.source.id,url:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/file'};
    b.dirty=false;
    if(binding){
      const next=ch.recordCharacterEditSaved(this.character,result,binding,this.session.getActiveId());
      if(next)this.work.characterEdit=next;
    }
    this.notice=koEn('새 이미지로 저장했어요.','Saved as a new image.');
    this.change();await this.session.flush();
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
