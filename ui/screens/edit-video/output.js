import {running,videoEditIdentifier as valid,videoEditRenderFingerprint as fingerprint,videoEditResultState} from '../../../shared/edit-video-state.js';
import {videoEditUpscaleStatus} from '../../../shared/edit-video-upscale.js';
import {koEn as tr,t} from '../../../shared/i18n.js';

// One durable ticket per work. Retry the same request id if the admission reply was lost.
export class VideoOutput {
  constructor(owner){this.w=owner}
  get ticket(){return this.w.jobs[this.w.work.id]}
  get busy(){return this.w.admitting||this.checking||this.registering||running(this.w.job)}
  /** The name and folder a finished video is saved under. */
  get receipt(){const {work,folder}=this.w;return {name:work.name,...(folder?{folder}:{})}}
  get result(){
    const w=this.w,job=w.job;
    if(job?.status!=='succeeded'||!job.result)return null;
    const result=videoEditResultState(w);
    return {...result,stale:!w.jobSettings||result.stale||job.sourceId!==w.work.sourceId||
      Boolean(job.sourceRevision&&job.sourceRevision!==w.work.source?.revision)};
  }
  reset(){
    clearTimeout(this.timer);
    this.checking=this.registering=this.stopping=this.disconnected=false;
    Object.assign(this.w,{job:null,jobSettings:'',compare:'edit',admitting:false});
  }
  resume(){
    const w=this.w,last=w.work.latestJob,prior=this.ticket;
    if(prior?.request&&prior.request.requestId!==last?.requestId){
      this.disconnected=true;return;
    }
    const id=last?.id||prior?.id;
    if(!valid(id))return;
    const match=prior?.id===id||prior?.request&&last?.requestId===prior.request.requestId;
    w.jobs[w.work.id]={...(match?prior:{}),id,request:undefined};
    w.store();
    void this.observe(false);
  }
  async start(mode){
    const w=this.w;
    if(this.busy||this.disconnected||w.locked||!w.work.sourceId)return;
    const status=videoEditUpscaleStatus(w);
    if(w.draft.upscale.enabled&&!status[mode+'Ready'])return;
    const range=status.range,start=Math.min(Math.max(0,w.previewStart),Math.max(0,range-.01));
    const duration=Math.max(.01,Math.min(w.previewDuration,range-start,30));
    w.admitting=true;w.compare='edit';w.paint();
    try{
      if(!await w.flush(true)||w.closed)return;
      w.jobs[w.work.id]={request:{requestId:crypto.randomUUID(),expectedRevision:w.work.revision,mode,
        ...(mode==='preview'?{start,duration}:{save:this.receipt})},settings:fingerprint({sourceId:w.work.sourceId,settings:w.draft})};
      w.store();
      await this.submit();
    }finally{w.admitting=false;w.paint()}
  }
  async submit(){
    const w=this.w,ticket=this.ticket,owner=w.owner;
    if(!ticket?.request||this.checking)return;
    this.checking=true;w.error='';w.paint();
    try{
      const {job}=await w.api.request('/works/'+w.work.id+'/render',ticket.request);
      if(!w.owns(owner))return;
      if(!valid(job?.id)||job.requestId!==ticket.request.requestId||job.workId!==w.work.id)throw Error(t('editVideo.error'));
      ticket.id=job.id;delete ticket.request;
      w.store();await this.accept(job,true);
    }catch(error){
      if(!w.owns(owner))return;
      this.disconnected=!error.status||error.status>=500;
      if(!this.disconnected){delete w.jobs[w.work.id];w.store();w.conflict=error.status===409}
      w.fail(error);
    }finally{if(w.owns(owner)){this.checking=false;w.paint()}}
  }
  async observe(show=true,stop=false){
    const w=this.w,owner=w.owner,id=this.ticket?.id;
    if(!valid(id)||this.stopping)return;
    clearTimeout(this.timer);
    this.checking=true;this.stopping=stop;w.paint();
    const attempt=this.attempt=Symbol();
    try{
      const {job}=await w.api.request('/jobs/'+id+(stop?'/cancel':''),stop?{}:undefined);
      if(!w.owns(owner)||this.attempt!==attempt||this.ticket?.id!==id)return;
      if(job?.id!==id||job.workId!==w.work.id)throw Error(t('editVideo.error'));
      await this.accept(job,show);
    }catch(error){
      if(!w.owns(owner)||this.attempt!==attempt)return;
      this.disconnected=true;w.fail(error);
      if(!error.status||error.status>=500)this.schedule(show);
    }finally{if(w.owns(owner)&&this.attempt===attempt){this.stopping=this.checking=false;w.paint()}}
  }
  schedule(show){
    const delay=this.w.ctx.pollMs||1800;
    this.timer=setTimeout(()=>void this.observe(show),document.hidden?Math.max(delay,5000):delay);
  }
  async accept(job,show){
    const w=this.w;
    if(this.disconnected)w.error='';
    this.disconnected=false;
    if(job.status!=='succeeded')w.compare='edit';
    w.job=job;
    w.jobSettings=job.settings?fingerprint({sourceId:job.sourceId,settings:job.settings}):this.ticket.settings;
    if(running(job))return this.schedule(show);
    if(job.status==='failed')w.error=job.error?.message||t('editVideo.error');
    if(show&&this.result?.url&&!this.result.stale)w.compare='after';
    // The server saves it when it is done; asked again here, it answers with what it saved or says why it could not.
    if(job.saveAs&&this.result&&(show||!job.saved?.assetId))await this.register();
  }
  async register(){
    const w=this.w,owner=w.owner,job=w.job;
    if(!this.result||job.mode!=='export'||this.registering||this.ticket.id!==job.id)return;
    this.registering=true;w.paint();
    try{
      const path='/jobs/'+job.id;
      const fresh=(await w.api.request(path)).job;
      if(!w.owns(owner)||fresh.id!==job.id||fresh.workId!==w.work.id||fresh.mode!=='export'||fresh.status!=='succeeded')return;
      const saved=fresh.saved?.assetId?fresh:(await w.api.request(path+'/save',job.saveAs||this.receipt)).job;
      if(!w.owns(owner))return;
      if(saved.id!==job.id||!valid(saved.saved?.assetId))throw Error(tr('등록 결과를 다시 확인해 주세요.','Check the save receipt.'));
      w.job=saved;w.error='';w.ctx.toast(t('editVideo.savedAsset'));
    }catch(error){if(w.owns(owner))w.fail(error)}
    finally{if(w.owns(owner)){this.registering=false;w.paint()}}
  }
}
