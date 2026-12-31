import {appRequest} from '../../shared/app-request.js';
import {createMotionProject,authoredMotion,blankMotion,validMotionId} from '../../shared/motion-project.js';
import {createCreationSession,mountCreationScreen} from '../../shared/creation-session.js';
import {isDefaultWorkTitle} from '../../shared/creation-text.js';
import {motionText as tr} from '../../shared/locales/composer-motion.js';
import {readEnvironments} from './comfy-environments.ts';
import {workGestures,selectedAsset,type CreationAsset as Asset,type ChooseAsset,type CreationContext} from './creation-context.ts';

export type Role='base'|'ref';
export type InputMethod='computer'|'assets'|'search';
type Incoming={assetId?:string;name?:string;asset?:Asset;mediaType?:string};
type Credit={site:string;title?:string;author?:string;page?:string;license?:string;id:string};
type Source=Asset&{url:string;source?:Credit};
type Visual={framing?:string;badges?:string[];body?:{h:number};error?:string;loading?:boolean};
type Site={id:string;label:string;manual?:boolean;business?:boolean;configured:boolean;keySource?:string;home?:string;keyUrl?:string;license?:string};
export type Hit={id:string;site:string;duration:number;height:number;width:number;author?:string;title?:string;hasPreview:boolean;tags?:string[];badges?:string[]};
export type Stock={sites?:Site[];move:string;own:string;error:string;selected:string[];loading?:boolean;searched?:boolean;importing?:boolean;
  chosen:string;solo:boolean;orientation:string;length:string;keyBusy?:string;results:Hit[]};
export type Take={id:string;status:string;quality:string;start?:number;seconds:number;createdAt:string;engine:string;error?:string;
  startedAt?:string;inLineSince?:string;waited?:number;expectedSeconds?:number;finishedAt?:string;baseSourceId:string;referenceSourceId:string;prepared?:boolean;warnings?:string[];
  result?:{assetId:string;name?:string;seconds:number};options?:{tune?:{windowFrames?:number}};
  crop?:{x:number;y:number;w:number;h:number}};
type State=Omit<ReturnType<typeof createMotionProject>['state'],'draft'|'takes'|'job'|'ref'|'base'|'look'|'refLook'|'picker'|'measured'>&{
  draft:ReturnType<typeof createMotionProject>['state']['draft']&{swapPace?:string};
  takes:Take[];job?:Take;ref?:Source;base?:Source;look?:Visual;refLook?:Visual;picker?:Stock;measured:Record<string,number>};
type MotionWork={base?:Source;ref?:Source;jobId?:string;jobIds?:string[];resultAssetId?:string};
export type MotionContext=CreationContext<MotionWork>&{
  chooseAsset:ChooseAsset;
  sendVideo?:(source:Incoming)=>boolean|void|Promise<boolean|void>;
};
export class MotionSession{
  readonly ctx:MotionContext;
  readonly project:ReturnType<typeof createMotionProject>;
  readonly works:ReturnType<typeof createCreationSession>;
  readonly state:State;
  private readonly lifetime=new AbortController();
  readonly update:()=>unknown;
  private picking=false;
  private opening=false;
  get signal(){return this.lifetime.signal}
  get locked(){const s=this.state;return !!(s.busy||s.uploading||s.stopping||s.picker?.importing||this.picking)}
  constructor(ctx:MotionContext,update:()=>unknown,reset:()=>void){
    this.ctx=ctx;
    const alive=()=>!this.signal.aborted;
    this.update=()=>alive()?update():undefined;
    const api=(url:string,{signal,...options}:{method?:string;body?:object;signal?:AbortSignal}={})=>appRequest(url,{...options,signal:signal?AbortSignal.any([signal,this.signal]):this.signal,fetcher:ctx.fetcher});
    const p=this.project=createMotionProject({api,environments:()=>readEnvironments(this.signal),alive,paint:this.update,edited:this.changed,pollMs:ctx.pollMs,
      title:()=>{const title=this.works.current()?.title;return isDefaultWorkTitle(title)?tr('untitled'):title},navigate:ctx.navigate,toast:ctx.toast});
    this.state=p.state as unknown as State;
    const opts={kind:'motion',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,
      paint:this.update,onChange:this.update,...workGestures(ctx,p.snapshot),hasLegacyWork:false,deferEmptyWork:true,
      saveSettingsOnlyDraft:false,hasAuthoredContent:authoredMotion,isBusy:()=>this.locked,
      getSnapshot:p.snapshot,createSnapshot:blankMotion,
      applySnapshot:(item:MotionWork)=>{reset();return p.applySnapshot(item)}};
    this.works=createCreationSession(opts);
  }
  async start(root:ShadowRoot,restore=false){
    try{await this.project.start()}catch(error){this.fail(error)}
    if(this.signal.aborted)return;
    await mountCreationScreen(this.works,root,restore,this.signal);
    this.update();
  }
  dispose(){
    this.lifetime.abort();this.project.dispose();this.works.unmount();
  }
  fail=(reason:unknown)=>{
    if(this.signal.aborted)return;
    this.state.error=reason instanceof Error?reason.message:tr('failed');this.update();
  };
  changed=()=>{
    if(this.signal.aborted)return;
    if(this.works.hasCurrent())this.works.capture({userEdit:true});
    this.update();
  };
  async asset(kind:Role){
    if(this.locked||!this.state.env)return;
    this.picking=true;this.update();
    try{
      const video=kind==='ref',type=video?'video':'image';
      const title=video?'pickRef':this.state.draft?.engine==='swap'?'pickPerson':'pickBase';
      const labels:Record<string,string>={assetsTitle:title,assetsDescription:title+'Help',
        search:video?'searchVideos':'searchPictures',choose:video?'use':'usePicture',useThis:'usePicture'};
      const choice=await this.ctx.chooseAsset({mediaType:type,words:key=>labels[key]?tr(labels[key]):undefined});
      if(!choice||this.signal.aborted)return;
      const asset=selectedAsset(choice,type);
      if(!asset||!validMotionId(asset.id))throw Error(tr(kind==='ref'?'dropNeedsVideo':'dropNeedsImage'));
      await this.project.fromAsset(kind,{assetId:asset.id,asset,name:asset.name});
    }catch(e){this.fail(e)}
    finally{this.picking=false;this.update()}
  }
  file(kind:Role,file?:File){
    if(!file||this.locked)return;
    if(!file.type.startsWith(kind==='ref'?'video/':'image/')){
      this.ctx.toast(tr(kind==='ref'?'dropNeedsVideo':'dropNeedsImage'),{kind:'error'});return;
    }
    return this.project.useFile(kind,file,this.signal);
  }
  async openAsset(item:Incoming){
    if(!item||!validMotionId(item.assetId)||this.signal.aborted||this.opening||this.works.blocked()||!this.state.env)return false;
    const type=item.mediaType||item.asset?.mediaType||'image';
    if(!['image','video'].includes(type)||item.asset?.mediaType&&item.asset.mediaType!==type)return false;
    this.opening=true;
    try{
      if((this.project.hasHistory()||!this.works.hasCurrent())&&!(await this.works.createWork()))return false;
      return await this.project.fromAsset(type==='video'?'ref':'base',item);
    }catch(e){this.fail(e);return false}
    finally{this.opening=false}
  }
  async send(){
    const result=this.state.job?.result,send=this.ctx.sendVideo;
    if(!result?.assetId||!send||this.signal.aborted)return;
    try{
      if(await send({assetId:result.assetId,name:result.name||this.state.base?.name||'',mediaType:'video'})!==false&&!this.signal.aborted)this.ctx.toast(tr('sentVideo'));
    }catch(e){this.fail(e)}
  }
}
