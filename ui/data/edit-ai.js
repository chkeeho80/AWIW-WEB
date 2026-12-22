import {imageGuidanceSession} from '../../shared/image-edit-guidance.js';
import '../../shared/locales/image-editor.js';
import '../../shared/locales/image-editor-guided.js';
import '../../shared/locales/image-editor-moss.js';
import '../../shared/locales/image-editor-flux3.js';
import '../../shared/locales/image-editor-preparation.js';
export function analysis(ctx,notify){
  return imageGuidanceSession({fetcher:ctx.fetcher,pollMs:ctx.pollMs,notify});
}
import {composerExecutionRequest} from '../../shared/composer-execution-environment.js';
import {restoreImageEditorDraft,defaultSteps} from '../../shared/image-edit-draft.js';
import {imageEditNeedsPreparation} from '../../shared/image-edit-prompt.js';
import {koEn,t} from '../../shared/i18n.js';

function assistReason(status){
  switch(status.code){
    case 'prompt_assist_busy':return koEn('진행 중인 로컬 AI 작업이 끝날 때까지 기다리거나 영문을 직접 입력해 주세요.','Wait for the local AI or enter English manually.');
    case 'prompt_assist_memory_low':return koEn('번역에 필요한 메모리가 부족해요. 다른 작업을 닫거나 영문을 직접 입력해 주세요.','Free memory or enter English manually.');
    case 'prompt_assist_unavailable':return koEn('로컬 텍스트 AI를 준비하거나 영문을 직접 입력해 주세요.','Prepare a local text model or enter English manually.');
    default:return status.reason||t('imageEditor.preparationUnavailable');
  }
}
const issue=key=>Error(t('imageEditor.'+key));
const capability={'reference-edit':'referenceEdit','native-inpaint':'nativeInpaint','flux3-reference-edit':'flux3ReferenceEdit','moss-reference-edit':'mossReferenceEdit'};
export function engineInfo(catalog,ai){
  const editing=catalog?.editing;
  if(ai.engine==='reference-edit'&&!editing?.referenceEdit&&!editing?.flux3ReferenceEdit)return editing;
  return editing?.[ai.generationMode==='guided'?'nativeGuidedGeneration':capability[ai.engine]];
}
export function guideCapability(catalog,mode){
  const guide=catalog?.structureGuide;
  return guide?.modes?.find(row=>row.mode===mode)||(mode==='canny'?guide:null);
}
const structure=a=>({mode:a.guideMode,...(a.guideMode==='canny'?{lowThreshold:a.lowThreshold,highThreshold:a.highThreshold}:{})});
const mask=a=>a.maskId?{maskId:a.maskId}:{maskDataUrl:a.maskDataUrl};
const region=a=>({maskExpansion:a.maskExpansion,feather:a.feather,contextPadding:a.contextPadding});
const reference=a=>a.reference&&a.operation!=='remove'?{referenceSourceId:a.reference.id}:{};
const instruction=a=>a.generationMode==='guided'
  ?{generationMode:'guided',operation:'modify',engine:'native-inpaint',replacementPrompt:a.generationPrompt.trim(),scenePrompt:''}
  :{operation:a.operation,engine:a.engine,replacementPrompt:a.replacementPrompt.trim(),scenePrompt:a.scenePrompt.trim()};
const guideUsed=a=>a.generationMode==='guided'||a.engine==='native-inpaint'&&a.guideEnabled&&a.operation!=='remove';
// Fun Union sees nothing of the original once all of it is selected, unless a structure guide holds the scene.
export const wholeImageConflict=a=>a.engine==='native-inpaint'&&a.generationMode==='masked'&&!!a.wholeImage&&!guideUsed(a);
export function editBlocker(a,catalog){
  if(a.uncertain)return koEn('이전 요청을 먼저 확인해 주세요.','Check the last request first.');
  if(!engineInfo(catalog,a)?.available)return koEn('편집 모델을 준비해 주세요.','Prepare the edit model.');
  if(a.generationMode==='masked'&&(!a.hasMask||!(a.maskId||a.maskDataUrl)))return koEn('바꿀 영역을 선택하거나 칠해 주세요.','Select or paint the area to change.');
  if(guideUsed(a)&&(!a.guide||a.guide.sourceId!==a.source?.id||a.guide.mode!==a.guideMode))
    return guideCapability(catalog,a.guideMode)?.available?koEn('구조 가이드를 먼저 추출해 주세요.','Extract the guide first.'):t('imageEditor.guideReadiness_setup');
  if(wholeImageConflict(a))return t('imageEditor.'+(a.operation==='remove'?'removeWholeImageConflict':'wholeImageConflict'));
  const {replacementPrompt,operation,engine}=instruction(a);
  return !replacementPrompt&&(operation!=='remove'||engine==='moss-reference-edit')?koEn('편집할 내용을 적어 주세요.','Describe the change.'):'';
}
function generation(a,catalog){
  const reason=editBlocker(a,catalog);
  if(reason)throw Error(reason);
  const {engine,operation,replacementPrompt,scenePrompt}=instruction(a),info=engineInfo(catalog,a);
  if(!a.source||a.job||a.guideJob)throw issue('sourceError');
  const common={sourceId:a.source.id,engine,operation,replacementPrompt,steps:a.steps??defaultSteps(engine,operation,info),...(a.seed===null?{}:{seed:a.seed})};
  if(engine==='moss-reference-edit'){
    if(a.mossSettingsInvalid)throw issue('mossSettingsInvalid');
    if(a.reference)throw issue('mossSingleSource');
    return {...common,generationMode:'whole-image',...(a.sourceDigest?{sourceDigest:a.sourceDigest}:{}),...(a.mossSettings?{mossSettings:a.mossSettings}:{})};
  }
  if(a.generationMode!=='guided'&&operation!=='remove'&&engine==='native-inpaint'&&a.reference)throw issue('referenceConflict');
  const guided=guideUsed(a);
  const settings={...common,controlStrength:engine==='native-inpaint'?a.controlStrength:1,
    structureGuide:guided?{...structure(a),guideId:a.guide.id}:null,...(a.preparedAccepted&&a.prepared?.preparedId?{preparedId:a.prepared.preparedId}:{})};
  if(a.generationMode==='guided')return {...settings,generationMode:'guided'};
  return {...settings,...mask(a),...region(a),...reference(a),...(scenePrompt?{scenePrompt}:{})};
}
export class AiEdit{
  constructor(api,environment){
    if(!environment.environmentId)throw Error(koEn('Comfy 실행 환경을 선택해 주세요.','Choose a Comfy environment.'));
    this.api=api;this.env=environment;
    this.base='/api/comfy/environments/'+encodeURIComponent(environment.environmentId);
  }
  async request(path,body){
    const bound=body&&['/generate','/guide','/segment'].includes(path);
    try{
      const data=await this.api.request(this.base+'/image/edit'+path,bound?composerExecutionRequest(this.env,body):body);
      return path==='/prompt-assist/status'&&!data.available?{...data,reason:assistReason(data)}:data;
    }catch(error){
      if(error.code?.startsWith('prompt_assist_'))error.message=assistReason(error);
      throw error;
    }
  }
  async open(input){
    const data=await this.request('/sources',input);
    const ai=restoreImageEditorDraft({...this.env,source:data.source||data});
    if(!ai.source||ai.source.environmentId!==this.env.environmentId)throw issue('sourceError');
    return ai;
  }
  async transfer(a){
    if(!a.source)return {...a,...this.env};
    const result=await this.request('/transfer',{sourceEnvironmentId:a.environmentId,sourceId:a.source.id,...(a.reference?{
      referenceSourceId:a.reference.id,referenceEnvironmentId:a.reference.environmentId}:{}),...(a.maskId?{maskId:a.maskId}:{}),...(a.guide?{guideId:a.guide.id}:{})});
    const english=a.preparedAccepted?a.prepared?.prepared:null;
    const next=restoreImageEditorDraft({...a,...this.env,source:result.source,reference:result.reference,maskId:result.mask?.id||'',guide:result.guide,
      manualReplacementPrompt:a.manualReplacementPrompt||english?.replacementPrompt,manualScenePrompt:a.manualScenePrompt||english?.scenePrompt,
      prepared:null,preparedAccepted:false,candidate:null,comparisonResults:[],sourceDigest:''});
    if(!next.source||next.source.environmentId!==this.env.environmentId||a.reference&&!next.reference||a.guide&&!next.guide||a.maskId&&!next.maskId&&!next.maskDataUrl)throw issue('sourceError');
    return next;
  }
  async prepare(a,manual){
    const context=instruction(a);
    if(!manual){
      const status=await this.request('/prompt-assist/status');
      if(!status.available&&!status.vision?.available&&(context.replacementPrompt||context.scenePrompt))throw Error(status.reason||t('imageEditor.preparationUnavailable'));
    }
    const result=await this.request('/prompt-assist/prepare',{...context,mode:manual?'manual':'auto',
      ...(context.generationMode||!a.hasMask?{}:{sourceId:a.source.id,...mask(a),...region(a),...reference(a)}),
      ...(manual?{preparedReplacementPrompt:a.manualReplacementPrompt.trim(),preparedScenePrompt:context.generationMode?'':a.manualScenePrompt.trim()}:{})});
    if(!result.preparedId||typeof result.prepared?.replacementPrompt!=='string'||typeof result.prepared?.scenePrompt!=='string')throw issue('preparationInvalid');
    return result;
  }
  async preview(a){
    const data=await this.request('/region-preview',{sourceId:a.source.id,maskDataUrl:a.maskDataUrl,operation:a.operation,...region(a)});
    const {crop}=data;
    if(data.sourceId!==a.source.id||!crop||!['x','y','width','height'].every(k=>Number.isInteger(crop[k]))||crop.x<0||crop.y<0||crop.width<1||crop.height<1||
      crop.x+crop.width>a.source.width||crop.y+crop.height>a.source.height||Object.entries(region(a)).some(([k,v])=>data.controls?.[k]!==v))throw issue('regionResponseInvalid');
    return {url:this.checkedImage(a,data.mask,'masks').url,crop};
  }
  checkedImage(a,row,group){
    const url=this.base+'/image/edit/'+group+'/'+encodeURIComponent(row?.id)+'/file';
    if(!row?.id||row.url!==url||row.width!==a.source.width||row.height!==a.source.height)throw issue('imageError');
    return {...row,environmentId:a.environmentId};
  }
  async submit(a,kind,catalog,context,points,guideSourceId){
    let body;
    if(a.uncertain)throw issue('uncertain');
    if(kind==='guide'){
      const guide=structure(a);
      if(!guideSourceId&&!guideCapability(catalog,guide.mode)?.available)throw issue('guideReadiness_setup');
      if(guide.mode==='canny'&&guide.lowThreshold>=guide.highThreshold)throw issue('sourceError');
      body={sourceId:a.source.id,...guide,...(guideSourceId?{guideSourceId}:{})};
    }else if(kind==='segment')body={sourceId:a.source.id,points};
    else{
      body=generation(a,catalog);
      const manual=!!(a.manualReplacementPrompt.trim()||a.manualScenePrompt.trim());
      if(!body.preparedId&&(manual||imageEditNeedsPreparation(instruction(a))||!body.replacementPrompt)&&a.engine!=='moss-reference-edit'){
        const prepared=await this.prepare(a,manual);
        body.preparedId=prepared.preparedId;
      }
      const health=await this.request('/resources',{engine:a.engine});
      if(!health.canGenerate||!Array.isArray(health.issues))throw issue('memoryRequestError');
    }
    try{
      const reply=await this.request('/'+kind,{...body,...(kind!=='guide'&&context?{characterContext:context}:{})});
      if(kind==='guide'&&reply.guide)return {guide:this.guide(a,reply.guide)};
      const promptId=reply.promptId||reply.prompt_id||reply.job?.promptId;
      if(!promptId)throw issue('requestError');
      const job={promptId,status:'queued'};
      return kind==='guide'?{guideJob:{...job,sourceId:a.source.id,...structure(a)}}:{job,jobKind:kind==='segment'?'segment':'edit',jobPoints:points||[]};
    }catch(e){
      if(!e.statusCode||e.statusCode>=500)e.uncertain=true;
      throw e;
    }
  }
  guide(a,row){
    if(row.sourceId!==a.source.id||Object.entries(structure(a)).some(([k,v])=>row[k]!==v))throw issue('guideResponseInvalid');
    return this.checkedImage(a,row,'guides');
  }
  cancel(job){return this.api.request(this.base+'/cancel',{promptId:job.promptId})}
  async poll(a){
    const job=a.guideJob||a.job;
    const response=await this.request('/jobs/'+encodeURIComponent(job.promptId)),row=response.job||response;
    if(row.promptId&&row.promptId!==job.promptId)throw issue('requestError');
    if(['queued','running'].includes(row.status)||row.status==='complete'&&row.outputsFinalized===false)return {pending:row};
    const done=a.guideJob?{guideJob:null}:{job:null};
    if(!['complete','completed'].includes(row.status))return {...done,error:row.error?.message||row.error||t('imageEditor.failed')};
    if(a.guideJob)return {...done,guide:this.guide(a,row.guide)};
    if(a.jobKind==='segment'){
      const bitmap=this.checkedImage(a,row.mask,'masks');
      return {...done,maskId:bitmap.id,maskDataUrl:(await this.api.pixels(bitmap)).imageDataUrl,hasMask:true,points:a.jobPoints};
    }
    const candidate=this.checkedImage(a,row.result,'sources');
    // A take owns the settings that produced it. Never nest the entire history.
    const draft=restoreImageEditorDraft({...a,candidate:null,candidateDraft:null,comparisonResults:[],job:null,guideJob:null,compare:false});
    const past={sourceId:a.source.id,result:candidate,engine:a.engine,instruction:a.generationMode==='guided'?a.generationPrompt:a.replacementPrompt,mossSettings:a.mossSettings,draft};
    return {...done,candidate,candidateDraft:draft,compare:false,comparisonResults:[...a.comparisonResults,past].slice(-8)};
  }
}
