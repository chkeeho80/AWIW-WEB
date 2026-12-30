import '../../shared/locales/image-edit-source-picker.js';
import '../../shared/locales/image-postprocessing.js';
import {appRequest} from '../../shared/app-request.js';
import {environmentForNewWork,composerEnvironmentBinding} from '../../shared/composer-execution-environment.js';
import {restoreImagePostprocessingDraft as basicDraft,sourceRecord,imageDataUrl} from '../../shared/image-postprocessing-draft.js';
import {restoreImageEditorDraft as aiDraft} from '../../shared/image-edit-draft.js';
import {restoredSignature} from '../../shared/signature-shape.js';
import {koEn,t} from '../../shared/i18n.js';
import {readFile} from './asset-picker.ts';
import {finishEnlarge,startEnlarge} from './image-enlarge.ts';
import {readEnvironments} from './comfy-environments.ts';
import {recentPictures,selectedAsset} from './creation-context.ts';

export const emptyEdit=()=>({workspace:'edit-image',editorVisible:true,editor:{workspaceVersion:1,mode:'basic',basic:basicDraft(),ai:aiDraft()}});
export function restoreEdit(raw) {
  const saved=raw.editor||{},e=saved.workspaceVersion?saved:{mode:saved.source?'ai':'basic',ai:saved};
  const basic=basicDraft(e.basic),ai=aiDraft(e.ai);
  if(basic.signature)basic.signature=restoredSignature(basic.signature);
  return {...raw,editor:{...e,workspaceVersion:1,mode:e.mode==='ai'?'ai':'basic',basic,ai}};
}
// Keep extensions in storage only. Never pass them to Filerobot or carry them onto another source.
const knownBasic=new Set([...Object.keys(basicDraft()),'photoAdjustments','filterStrength','signature','enlarging']);
export function editSnapshot(work,previous){
  const basic=work.editor.basic,prior=previous?.editor?.basic;
  if(!prior||typeof prior!=='object'||Array.isArray(prior)||prior.source?.id!==basic.source?.id)return work;
  const extra=Object.keys(prior).filter(key=>!knownBasic.has(key));
  if(!extra.length)return work;
  const preserved=Object.fromEntries(extra.map(key=>[key,prior[key]]));
  return {...work,editor:{...work.editor,basic:{...preserved,...basic}}};
}
export function authoredEdit({editor:e,characterEdit}) {
  return !!(characterEdit||e.basic.dirty||e.basic.savedResult||e.ai.job||e.ai.guideJob||e.ai.hasMask||e.ai.candidate||e.ai.accepted.length||e.ai.replacementPrompt||e.ai.generationPrompt);
}
export function duplicateEdit(work) {
  const next=restoreEdit(work);
  delete next.characterEdit;
  delete next.pendingImage;
  next.editor.ai.job=null;next.editor.ai.guideJob=null;
  next.editor.basic.savedResult=null;delete next.editor.basic.enlarging;
  return next;
}
export async function imageInput(file){
  return readFile(file,new FileReader(),key=>t('imageEditSource.'+key));
}
export function pictureChoice(choice){
  if(choice.imageDataUrl)return choice;
  const row=selectedAsset(choice,'image');
  if(!row)throw Error(koEn('그림 번호를 확인할 수 없어요.','Invalid picture.'));
  return {assetId:row.id,name:row.name};
}
const route='/api/image-postprocessing';
export class EditImages{
  constructor(fetcher,signal){
    this.fetcher=fetcher;this.signal=signal;
  }
  request(path,body,method,signal){
    return appRequest(path,{fetcher:this.fetcher,signal:signal?AbortSignal.any([this.signal,signal]):this.signal,isCurrent:()=>!this.signal.aborted,body,method,fallback:koEn('그림을 처리하지 못했어요.','Image processing failed.')});
  }
  async environments(){return (await readEnvironments(this.signal)).items}
  environment(work,items,id){
    const saved=work.editor.environment||{},env=id||saved.environmentId||work.editor.ai.environmentId||work.environmentId||environmentForNewWork(items)?.id||'';
    return {environmentId:env,executionBinding:composerEnvironmentBinding(items,env)??(saved.environmentId===env?saved.executionBinding:null)};
  }
  async recent(){
    return (await recentPictures(url=>this.request(url))).slice(0,6);
  }
  async original(input,characterContext){
    const body=input.characterSource?{characterSource:input.characterSource}:input.assetId?{assetId:input.assetId}:{dataUrl:input.imageDataUrl||input.dataUrl,name:input.name};
    const data=await this.request(route+'/sources',{...body,...(characterContext?{characterContext}:{})});
    const source=sourceRecord(data.source||data);
    if(!source)throw Error(t('imagePostprocessing.sourceError'));
    return basicDraft({source});
  }
  /** A finished picture of a Character's own edit, kept in Assets as it is. */
  async keepForCharacter(characterSource,context){
    const {source}=await this.original({characterSource},context),saved=await this.request(route+'/save',{sourceId:source.id});
    if(!saved.assetId)throw Error(t('imagePostprocessing.error'));
    return saved;
  }
  async reopen(source){
    const row=await this.request(route+'/sources/'+encodeURIComponent(source.id));
    const checked=sourceRecord(row.source||row);
    if(!checked||checked.id!==source.id)throw Error(t('imagePostprocessing.draftMissing'));
    return checked;
  }
  async pixels(source){
    const response=await this.fetcher(source.url,{signal:this.signal});
    if(!response.ok)throw Error(t('imagePostprocessing.sourceError'));
    const blob=await response.blob();
    return imageInput(new File([blob],source.name||'image.png',{type:blob.type}));
  }
  async logo(value){
    return value.imageDataUrl?value:this.pixels({url:'/api/gallery/images/'+encodeURIComponent(value.assetId)+'/file',name:value.name});
  }
  async luts(){return (await this.request(route+'/luts')).items||[]}
  async addLut(file){
    if(!/\.cube$/i.test(file.name)||file.size>10*1024*1024)throw Error(t('imagePostprocessing.lutError'));
    const row=await this.request(route+'/luts',{name:file.name,content:await file.text()});
    if(!(row.lut||row).id)throw Error(t('imagePostprocessing.lutError'));
    return row.lut||row;
  }
  /** @param {string} [path] @param {unknown} [body] @param {string} [method] @param {AbortSignal} [signal] */
  signature(path='',body=undefined,method=undefined,signal=undefined){return this.request(route+'/signatures'+path,body,method,signal)}
  hdr(id,refresh=false){
    if(!id)return Promise.reject(Error(t('imagePostprocessing.hdrEnvironment')));
    if(refresh||this.hdrId!==id||!this.check){
      this.hdrId=id;
      this.check=this.request(route+'/hdr-capabilities?environmentId='+encodeURIComponent(id));
    }
    return this.check;
  }
  /** `onEnlarge` hears of the enlarging a save begins with, so that it can be stopped; stopped, there is no result. */
  async render(basic,capture,environment,save,signature,onEnlarge){
    const {source,lutId,lutStrength,targetNits,hdrBackground,outputFormat,enlarge}=basic;
    const hdr=save&&outputFormat==='hdr-avif';
    if(hdr){
      const status=await this.hdr(environment.environmentId);
      if(!status.available)throw Error(status.reason||t('imagePostprocessing.hdrUnavailable'));
    }
    const body={sourceId:source.id,...capture,lutId,lutStrength,
      ...(signature?{signature}:{}),...(save&&!hdr&&outputFormat!=='png'?{format:outputFormat}:{}),...(hdr?{...environment,targetNits,hdrBackground}:{})};
    let result;
    if(save&&enlarge){
      const job=await startEnlarge({...body,enlarge,environmentId:environment.environmentId});onEnlarge?.(job.id);
      result=await finishEnlarge(job,this.signal);
      if(!result)return null;
    }else result=await this.request(route+(hdr?'/hdr':save?'/save':'/preview'),body);
    if(save?!result.assetId:!imageDataUrl(result.dataUrl))throw Error(t('imagePostprocessing.error'));
    return result;
  }
}
